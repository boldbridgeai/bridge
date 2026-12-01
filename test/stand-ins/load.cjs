// Stand-in Claude Code under load (perf-load), started with "load" as its message: a long
// conversation in its log (~/load.json's mb, in megabytes: questions, tool calls with a page of
// output each, and answers), its screen done working; then at work for as long as ~/load.json's
// stream is more than its number (its folder's p<n>), as Claude Code is while it streams: its working
// line drawn again about 12 times a second, a line of what it did four times a second, and a tool
// call, its output and what it said added to its log every 0.7 s. Anything else is the stand-in
// Claude Code beside it in the kit's bin (claude-stand-in.cjs, a copy of stand-ins/claude.cjs).
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const args = process.argv.slice(2)
if (!args.includes('load')) { require(path.join(__dirname, 'claude-stand-in.cjs')); return }
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
const said = () => { try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), 'load.json'), 'utf8')) } catch { return {} } }
const id = opt('--session-id') || opt('--resume') || 'load'
const me = Number((/p(\d+)$/.exec(process.cwd()) || [])[1] || 0)
const project = path.join(os.homedir(), '.claude', 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-'))
fs.mkdirSync(project, { recursive: true })
const log = fs.openSync(path.join(project, `${id}.jsonl`), 'a')
let prev = null
let bytes = 0
const w = (o) => {
  const e = { sessionId: id, cwd: process.cwd(), uuid: `l-${Math.random().toString(36).slice(2)}`, parentUuid: prev, timestamp: new Date().toISOString(), ...o }
  prev = e.uuid
  const s = `${JSON.stringify(e)}\n`
  bytes += s.length
  fs.writeSync(log, s)
}
const output = 'line of tool output that a real session has plenty of, file contents and test logs\n'.repeat(25)
const step = (n) => {
  w({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${n}`, name: 'Read', input: { file_path: `billing/part-${n}.py` } }] } })
  w({ type: 'user', message: { role: 'user', content: [{ tool_use_id: `toolu_${n}`, type: 'tool_result', content: output }] } })
  w({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: `Step ${n}: ${'checked how each line is rounded before the total. '.repeat(4)}` }] } })
}
const mb = Number(said().mb) || 0.2
for (let i = 1; bytes < mb * 1e6; i++) {
  w({ type: 'user', message: { role: 'user', content: `Question ${i}: look at the invoices from batch ${i} and say which ones round the tax twice.` } })
  step(`h${i}`)
}

const rule = '─'.repeat(60)
const spin = ['·', '✢', '✳', '✶', '✻', '✽']
let n = 0
let frame = 0
let began = 0
let timers = []
const out = (s) => process.stdout.write(s)
// Its working line, box and footer at the bottom, drawn over themselves (drawn: how many lines).
let drawn = 0
const draw = (working) => {
  const lines = [working ? `${spin[frame % spin.length]} Pondering… (${Math.round((Date.now() - began) / 1000)}s · ↓ ${n * 37} tokens · esc to interrupt)` : '✻ Brewed for 6s', rule, '❯ \x1b[7m \x1b[27m', rule, '  ⏵⏵ auto mode on (shift+tab to cycle)']
  out(`${drawn ? `\x1b[${drawn}A\r` : ''}${lines.map((l) => `\x1b[2K${l}`).join('\r\n')}\r\n`)
  drawn = lines.length
}
const start = () => {
  began = Date.now()
  w({ type: 'user', message: { role: 'user', content: 'Carry on with the billing export.' } })
  timers = [
    setInterval(() => { frame++; draw(true) }, 80),
    setInterval(() => { n++; out(`\x1b[${drawn}A\r\x1b[0J\x1b[38;5;174m⏺\x1b[39m Step ${n}: read billing/part-${n}.py and checked how each line is rounded before the total.\r\n`); drawn = 0; draw(true) }, 250),
    setInterval(() => step(n), 700),
  ]
}
const stop = () => {
  for (const t of timers) clearInterval(t)
  timers = []
  w({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Done for now.' }] } })
  draw(false)
}
out('\x1b[?2004h')
draw(false)
if (process.stdin.isTTY) process.stdin.setRawMode(true)
process.stdin.on('data', () => {})
setInterval(() => {
  const on = me < (Number(said().stream) || 0)
  if (on && !timers.length) start()
  else if (!on && timers.length) stop()
}, 400)
