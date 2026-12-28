// The Chief of Staff's stand-in Claude Code (stand-ins/helper-claude.cjs) with more of what the real one
// does between two messages (chief-turns):
//   its Rewind list: Esc twice at its prompt lists what it was sent, ↑ and ↓ move, Enter goes back to just
//     before that one, its log carrying on from there, Esc leaves (Edit and Undo in Chat go by it);
//   a blank row between its working line and its box, as it draws it, so a terminal of 5 rows doesn't show
//     that it's at work;
//   [first <words>]: says that and goes on, logged as the part of a reply it is;
//   [bg <seconds> <line>]: runs a command and leaves it running; when it's over, that long after, it's told
//     so, in the middle of a turn (an attachment in its log) or by itself (a turn of its own), and half a
//     second later adds the line to state/playbook.md, its command logged;
//   [cont <line>]: adds that line once it's next told to go on ("continue");
//   Ctrl+W in its box: back to the last space.
import fs from 'node:fs'
import path from 'node:path'
import { TEST } from './harness.mjs'

export function rewinding() {
  let s = fs.readFileSync(path.join(TEST, 'stand-ins', 'helper-claude.cjs'), 'utf8')
  const put = (a, b) => { if (s.split(a).length !== 2) throw new Error(`The stand-in changed: ${a.slice(0, 80)}`); s = s.replace(a, () => b) }
  put("const draw = () => {\n  const head = state === 'trust'", `const sent = [], before = [], conts = []
let sel = 0, escAt = 0
const list = () => [' Rewind', '', ...sent.map((m, i) => \`\${i === sel ? ' ❯ ' : '   '}\${m.replace(/\\s+/g, ' ').slice(0, 60)}\`), \`\${sel === sent.length ? ' ❯ ' : '   '}(current)\`, '', ' Enter to continue · Esc to exit']
const draw = () => {
  const head = state === 'rewind' ? list() : state === 'trust'`)
  put("esc to interrupt)` : '✻ Brewed for 3s', rule,", "esc to interrupt)` : '✻ Brewed for 3s', '', rule,")
  put('  while (s.length) {\n    if (pasting) {', `  if (state === 'rewind') {
    for (const [k] of s.matchAll(/\\x1b\\[[AB]|[\\r\\n]|\\x1b|./g)) {
      if (k === '\\x1b[A') sel = Math.max(0, sel - 1)
      else if (k === '\\x1b[B') sel = Math.min(sent.length, sel + 1)
      else if (k === '\\x1b') state = 'idle'
      else if (k === '\\r') { if (sel < sent.length) prev = before[sel]; sent.length = sel; state = 'idle' }
    }
    return draw()
  }
  while (s.length) {
    if (pasting) {`)
  put("      if (state === 'working' && timer) {", `      if (state === 'idle') { if (Date.now() - escAt < 1500) { escAt = 0; state = 'rewind'; sel = sent.length; draw(); return } escAt = Date.now() }
      if (state === 'working' && timer) {`)
  put("        if (!message) note('chief-got.log', { session: id, text })", `        if (!message) note('chief-got.log', { session: id, text })
        before[sent.length] = prev
        sent.push(text)
        for (const [, words] of text.matchAll(/\\[first ([^\\]]+)\\]/g)) setTimeout(() => reply(words), 60)
        if (/^continue\\b/i.test(text)) for (const line of conts.splice(0)) {
          tool('Bash', { command: \`echo '- \${line}' >> state/playbook.md\` })
          setTimeout(() => fs.appendFileSync(path.join(process.cwd(), 'state', 'playbook.md'), \`- \${line}\\n\`), 50)
        }
        for (const [, line] of text.matchAll(/\\[cont ([^\\]]+)\\]/g)) conts.push(line)
        for (const [, wait, line] of text.matchAll(/\\[bg (\\d+) ([^\\]]+)\\]/g)) {
          const call = \`toolu_bg\${Math.random().toString(36).slice(2, 8)}\`
          w({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: call, name: 'Bash', input: { command: \`sleep \${wait}\`, run_in_background: true } }], stop_reason: 'tool_use' } })
          setTimeout(() => {
            const news = \`<task-notification>\\n<task-id>b1</task-id>\\n<tool-use-id>\${call}</tool-use-id>\\n<status>completed</status>\\n<summary>Background command completed</summary>\\n</task-notification>\`
            const alone = state !== 'working'
            if (alone) { user(news); state = 'working'; began = Date.now(); draw() } else w({ type: 'attachment', attachment: { type: 'queued_command', prompt: news, commandMode: 'task-notification', origin: { kind: 'task-notification' } } })
            setTimeout(() => {
              tool('Bash', { command: \`echo '- \${line}' >> state/playbook.md\` })
              setTimeout(() => { fs.appendFileSync(path.join(process.cwd(), 'state', 'playbook.md'), \`- \${line}\\n\`); if (alone) { reply('Noted.', true); state = 'idle'; draw() } }, 50)
            }, 500)
          }, wait * 1000)
        }`)
  put("      } else if (c === '\\x7f' || c === '\\b') {", "      } else if (c === '\\x17') { box = box.replace(/\\S+\\s*$/, ''); shownBox = box; draw() } else if (c === '\\x7f' || c === '\\b') {")
  put('function begin() {', 'function begin() {\n  if (message) { before[0] = prev; sent.push(message) }')
  return s
}
