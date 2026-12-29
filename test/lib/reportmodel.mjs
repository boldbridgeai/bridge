// A stand-in for Anthropic's API, for Insights' report (server/report.js): it reads what it's given as a
// model would (the excerpts, then the notes, what was counted and the meetings), answers in the shape
// asked for, and counts what was sent. No model is asked anything.
//   notes(c): the note on one conversation, else the plain one below. write(given): the report, as JSON.
//   wait: ms before each answer (false in a list: until let go). fails: { status, message } for all of them.
//   garbled(kind, n): the text to answer the nth request of a kind with, instead of JSON.
import http from 'node:http'

const tokens = (s) => Math.ceil(s.length / 3.6)
// The conversations in a reader's request: { id, place, label, says: [what they said], agent: [what came before each] }.
export function talksIn(text) {
  return text.split(/\n\n(?=\[c\d+\])|\n(?=\[c\d+\])/).filter((x) => /^\[c\d+\]/.test(x)).map((block) => {
    const lines = block.split('\n')
    const [, id, place, label] = /^\[(c\d+)\] (.+?), (.+?), [\d.]+ (?:h|min)$/.exec(lines[0]) || []
    const c = { id, place, label, says: [], agent: [] }
    let before = ''
    for (const l of lines.slice(1)) { const a = /^agent: (.*)$/.exec(l), u = /^u(\d+): (.*)$/.exec(l); if (a) before = a[1]; else if (u) { c.says[u[1] - 1] = u[2]; c.agent[u[1] - 1] = before; before = '' } }
    return c
  })
}
// The writer's: { talks: [{ id, place, goal, line, wrong: [{ kind, what, at, quote }] }], finds: { id: { ref, say } }, meets, written }.
export function givenIn(text) {
  const talks = [], finds = [], meets = [], written = []
  for (const l of text.split('\n')) {
    let m
    if ((m = /^(c\d+) (.+?), \w{3}, \w{3} \d+: (.*)$/.exec(l))) talks.push({ id: m[1], place: m[2], line: m[3], goal: m[3].split('. ')[0].replace(/\.$/, ''), wrong: [] })
    else if ((m = /^ {2}([a-z ]+): (.*)\. (u\d+): "(.*)"$/.exec(l))) talks.at(-1)?.wrong.push({ kind: m[1], what: m[2], at: m[3], quote: m[4] })
    else if ((m = /^(f\d+): (.*)$/.exec(l))) finds.push({ ref: m[1], say: m[2] })
    else if ((m = /^(m\d+): (.*)$/.exec(l))) meets.push({ id: m[1], line: m[2] })
    else if (/^- /.test(l)) written.push(l.slice(2))
  }
  return { talks, finds, meets, written, text }
}
const PUT_RIGHT = /\bonly\b|\bstill\b|\bfailed again\b|\bput .* back\b|\bundo\b|\bwhy did you\b/i
const kindOf = (s) => (/only|put .* back|undo|why did you/i.test(s) ? 'too much' : 'not checked')
export const plainNote = (c) => ({
  id: c.id, goal: c.says[0]?.split(/\s+/).slice(0, 13).join(' ') || 'Nothing', done: 'It was changed the way they asked, with a test for it, and nothing else was touched', how: 'done',
  wrong: c.says.flatMap((s, i) => (i && PUT_RIGHT.test(s) ? [{ kind: kindOf(s), at: `u${i + 1}`, what: kindOf(s) === 'too much' ? 'Changed more than was asked for' : 'Called it done after trying it once' }] : [])).slice(0, 2),
})

export async function reportModel({ notes = plainNote, write, wait = 0, fails = null, garbled = null } = {}) {
  const s = { notes, write, wait, fails, garbled, sent: [], open: 0, most: 0, gone: 0 }
  const held = []
  s.letGo = () => { s.wait = 0; for (const go of held.splice(0)) go() }
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (x) => { body += x })
    req.on('end', async () => {
      const send = (code, o) => { if (!res.destroyed) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) } }
      if (req.method === 'GET') return send(200, { data: [{ type: 'model', id: 'claude-opus-4-5-20251101', display_name: 'Claude Opus 4.5', created_at: '2025-11-01T00:00:00Z' }, { type: 'model', id: 'claude-haiku-4-5-20251001', display_name: 'Claude Haiku 4.5', created_at: '2025-10-01T00:00:00Z' }], has_more: false })
      const b = JSON.parse(body || '{}')
      const system = typeof b.system === 'string' ? b.system : (b.system || []).map((x) => x.text).join('\n')
      const text = b.messages.map((m) => (typeof m.content === 'string' ? m.content : m.content.map((x) => x.text || '').join('\n'))).join('\n')
      const kind = /take short notes/.test(system) ? 'reader' : /You write a report/.test(system) ? 'writer' : 'other'
      const n = s.sent.filter((x) => x.kind === kind).length
      const one = { kind, model: b.model, system, text, tokens: tokens(system) + tokens(text), out: 0 }
      s.sent.push(one)
      s.open++; s.most = Math.max(s.most, s.open)
      let done = false
      res.on('close', () => { if (!done) { s.gone++; s.open-- } })
      if (s.wait === false) await new Promise((r) => held.push(r))
      else if (s.wait) await new Promise((r) => setTimeout(r, s.wait))
      if (res.destroyed) return
      done = true; s.open--
      if (s.fails) return send(s.fails.status, { type: 'error', error: { type: 'rate_limit_error', message: s.fails.message } })
      const out = s.garbled?.(kind, n) ?? JSON.stringify(kind === 'reader' ? { notes: talksIn(text).map(s.notes) } : kind === 'writer' ? s.write(givenIn(text)) : {})
      one.out = tokens(out)
      send(200, { type: 'message', role: 'assistant', model: b.model, content: [{ type: 'text', text: out }], stop_reason: 'end_turn', usage: { input_tokens: one.tokens, output_tokens: one.out } })
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  s.url = `http://127.0.0.1:${server.address().port}`
  s.close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(r) })
  s.sum = (kind, from = 0) => s.sent.slice(from).filter((x) => x.kind === kind).reduce((a, x) => a + x.tokens, 0)
  // (Both models through one key: what's picked for each job is the app's own choice.)
  s.env = { ANTHROPIC_API_KEY: 'sk-ant-test-report', BRIDGE_ANTHROPIC_URL: s.url }
  return s
}
