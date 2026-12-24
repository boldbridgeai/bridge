// Codex's steps when it works in code mode, as its current models do (tool_mode code_mode_only,
// codex-rs/models-manager/models.json): each call is one named exec whose input is JavaScript that
// calls its tools ("await tools.exec_command({cmd: "npm test"})"), and a wait for one still running.
// What it did is read from the steps Codex logs beside it (transcripts.js, item_completed); the code
// is read for what isn't logged so: its plan, a step still running, and a conversation in its older
// history mode (codex-rs/rollout/src/policy.rs). Only read here, never run.
const MAX = 200_000 // of one call's code
const MOST = 40 // steps from one call

// A value as it's written: a string, a number, a list, an object ({ cmd: "ls" }), strings joined with
// +, or a name given one of those earlier (const patch = "…"). undefined for anything worked out as it
// runs. at: where it starts. Returns { v, end }.
function read(s, at, names, deep = 0) {
  const skip = (i) => { for (;;) { const m = /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(s.slice(i, i + 4000)); if (!m) return i; i += m[0].length } }
  const one = (i) => {
    i = skip(i)
    const c = s[i]
    if (deep > 12 || c == null) return { v: undefined, end: i }
    if (c === '"' || c === "'" || c === '`') {
      let out = '', known = true, j = i + 1
      for (; j < s.length && s[j] !== c; j++) {
        if (c === '`' && s[j] === '$' && s[j + 1] === '{') known = false
        if (s[j] !== '\\') { out += s[j]; continue }
        const e = s[++j]
        if (e === 'u' || e === 'x') {
          const m = (e === 'x' ? /^([0-9a-f]{2})/i : /^(?:([0-9a-f]{4})|\{([0-9a-f]{1,6})\})/i).exec(s.slice(j + 1, j + 10))
          const n = m ? parseInt(m[1] || m[2], 16) : NaN
          if (n <= 0x10ffff) { out += e === 'x' || m[1] ? String.fromCharCode(n) : String.fromCodePoint(n); j += m[0].length }
        } else if (e !== '\n') out += { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' }[e] ?? e ?? ''
      }
      return { v: known && j < s.length ? out : undefined, end: j + 1 }
    }
    if (c === '[' || c === '{') {
      const list = c === '['
      const v = list ? [] : Object.create(null)
      const close = list ? ']' : '}'
      let j = skip(i + 1)
      while (j < s.length && s[j] !== close) {
        const from = j
        let key = null
        if (!list) {
          const k = /^(?:([A-Za-z_$][\w$]*)|"([^"\\\n]*)"|'([^'\\\n]*)')/.exec(s.slice(j, j + 300))
          if (k) {
            key = k[1] ?? k[2] ?? k[3]
            j = skip(j + k[0].length)
            if (s[j] === ':') j++
            else { if (k[1] && (s[j] === ',' || s[j] === '}')) v[key] = names.get(key); key = null } // ({ cmd })
          }
        }
        if (list || key != null) {
          const r = read(s, j, names, deep + 1)
          if (list) v.push(r.v); else v[key] = r.v
          j = r.end
        }
        j = skip(past(s, j, ',' + close))
        if (s[j] === ',') j = skip(j + 1)
        if (j <= from) return { v: undefined, end: s.length } // (nothing read: not a value after all)
      }
      let end = j + 1
      const join = list && /^\s*\.join\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')\s*\)/.exec(s.slice(end, end + 60))
      if (join) { end += join[0].length; return { v: v.every((x) => typeof x === 'string') ? v.join((join[1] ?? join[2]).replace(/\\n/g, '\n')) : undefined, end } }
      return { v, end }
    }
    const w = /^(?:-?\d[\d_.]*|[A-Za-z_$][\w$]*)/.exec(s.slice(i, i + 200))?.[0]
    if (!w) return { v: undefined, end: i }
    const v = /^-?\d/.test(w) ? Number(w.replace(/_/g, '')) : w === 'true' ? true : w === 'false' ? false : w === 'null' ? null : names.get(w)
    return { v, end: i + w.length }
  }
  let r = one(at)
  for (;;) {
    const i = skip(r.end)
    if (s[i] !== '+' || s[i + 1] === '+') {
      // (More to it: a call, a field, a sum. Not known from here.)
      return /[.([*/%?&|<=]/.test(s[i] || '') && !(s[i] === '=' && deep === 0) ? { v: undefined, end: r.end } : r
    }
    const b = one(i + 1)
    r = { v: typeof r.v === 'string' && typeof b.v === 'string' ? r.v + b.v : undefined, end: Math.max(b.end, i + 1) }
  }
}
// From i on to the first of stop at this depth, past any strings and brackets on the way.
function past(s, i, stop) {
  let depth = 0
  for (; i < s.length; i++) {
    const c = s[i]
    if (!depth && stop.includes(c)) return i
    if (c === '"' || c === "'" || c === '`') { for (i++; i < s.length && s[i] !== c; i++) if (s[i] === '\\') i++ } else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) depth--
  }
  return i
}

// The tools a call's code uses, in order: [{ tool, input }], input what each is given (an object or
// text), undefined where that's worked out as it runs.
export function codeCalls(code) {
  const s = String(code || '').slice(0, MAX)
  const out = []
  const names = new Map()
  // Strings and comments are passed over, so a tool named inside one is never taken for a call.
  const next = /"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|`(?:[^`\\]|\\[\s\S])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\/|\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*|\btools(?:\.([A-Za-z_$][\w$]*)|\[\s*["']([\w$.-]+)["']\s*\])\s*\(/g
  for (let m; out.length < MOST && (m = next.exec(s));) {
    if (m[1]) {
      if (/["'`[{]/.test(s[next.lastIndex] || '')) { const r = read(s, next.lastIndex, names); if (r.v !== undefined) { names.set(m[1], r.v); next.lastIndex = Math.max(next.lastIndex, r.end) } }
    } else if (m[2] || m[3]) out.push({ tool: m[2] || m[3], input: s[next.lastIndex] === ')' ? undefined : read(s, next.lastIndex, names).v })
  }
  return out
}

// Whether a logged call is one of these.
export const isCode = (p) => p?.type === 'custom_tool_call' && p.name === 'exec' && typeof p.input === 'string'
// The patch one of its steps makes, as its text, or ''.
export const patchOf = ({ tool, input }) => {
  const x = tool === 'apply_patch' ? (typeof input === 'string' ? input : input?.input ?? input?.patch) : tool === 'exec_command' ? input?.cmd : null
  return typeof x === 'string' && x.includes('*** Begin Patch') ? x : ''
}
// The plan it wrote last in one ([{ step, status }]), or null.
export const codePlan = (code) => codeCalls(code).findLast((c) => c.tool === 'update_plan' && Array.isArray(c.input?.plan))?.input.plan || null

const first = (v) => String(v ?? '').split('\n')[0].slice(0, 140)
// What to say of a step, from what its tool was given.
export const hintOf = (tool, a) => {
  if (typeof a === 'string') return tool === 'apply_patch' ? '' : first(a)
  if (!a || typeof a !== 'object') return ''
  const c = Array.isArray(a.command) ? shellLine(a.command) : a.cmd ?? a.command
  return first([c, a.path, a.query, a.q, a.url, a.message, a.prompt].find((x) => typeof x === 'string' && x.trim()))
}
// A command's own words, out of the shell it was run by (["/bin/zsh", "-lc", "npm test"]).
export const shellLine = (c) => (Array.isArray(c) ? (c.length === 3 && /^-\w*c$/.test(c[1]) ? String(c[2]) : c.join(' ')) : String(c ?? ''))

// A step Codex logged as done (item_completed, codex-rs/protocol/src/items.rs), as Chat shows one:
// { id, tool, hint, changes: the item's own, failed }, or null for anything that isn't a step.
const strOf = (v) => (typeof v === 'string' ? v : '')
export function itemStep(item) {
  if (!item || typeof item.id !== 'string') return null
  const failed = item.status === 'failed' || item.status === 'declined'
  const as = (tool, hint, more) => ({ id: item.id, tool, hint: first(hint), failed, ...more })
  if (item.type === 'CommandExecution') return as('exec_command', shellLine(item.command), { cmd: shellLine(item.command) })
  if (item.type === 'FileChange') return item.changes && typeof item.changes === 'object' ? as('apply_patch', Object.keys(item.changes).join(', '), { changes: item.changes }) : null
  if (item.type === 'McpToolCall') return as(strOf(item.tool) || 'tool', hintOf('', item.arguments) || strOf(item.server))
  if (item.type === 'DynamicToolCall') return as(strOf(item.tool) || 'tool', hintOf('', item.arguments))
  if (item.type === 'WebSearch') return as('web_search', strOf(item.query) || strOf(item.action?.query) || strOf(item.action?.url))
  if (item.type === 'ImageView') return as('view_file', strOf(item.path))
  if (item.type === 'CollabAgentToolCall') return as(/spawn|send/i.test(strOf(item.tool)) ? 'spawn_agent' : strOf(item.tool) || 'subagent', item.prompt)
  return null
}
// Whether a step read from its code can be this one.
const plain = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '')
export function sameStep(tool, step) {
  if (tool === step.tool) return true
  if (step.tool === 'web_search') return /^web/.test(tool)
  if (step.tool === 'view_file') return tool === 'view_image'
  return step.tool.length > 2 && plain(tool).endsWith(plain(step.tool))
}
