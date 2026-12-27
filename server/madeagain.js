// An agent's own changes to one file, made again on a text, from what its log says it was told to do
// (transcripts.js callsSince): how the guard on Chief of Staff's playbook and ledger (agentmemory.js)
// knows a change is the Chief's. Nothing is run. What it can't follow exactly it doesn't guess at: the
// text made here is only ever compared with the file's, so anything followed wrongly is only a change
// that can't be told whose it is.
//   - edits that say what they replace (Claude Code, Gemini CLI, Copilot CLI, Antigravity CLI, each in
//     its own words) and a whole file written;
//   - in a command: words added or written with echo, printf, cat or tee (a here-document), and sed in
//     place with s and d. A command with anything else in it that names the file (a variable, a pipe, a
//     loop, a script) can't be followed: null.
import path from 'node:path'

export function madeAgain(from, calls, file) {
  let text = from
  const swap = (e) => {
    const a = e?.old_string ?? e?.old_str ?? e?.Target
    const b = e?.new_string ?? e?.new_str ?? e?.Replacement
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !text.includes(a)) return
    text = e.replace_all === true ? text.split(a).join(b) : text.replace(a, () => b)
  }
  for (const c of calls) {
    const cmd = commandOf(c)
    if (cmd != null) {
      const next = afterCommand(text, cmd, file)
      if (next == null) return null
      text = next
      continue
    }
    const i = c.input
    if (!i || typeof i !== 'object') continue
    const p = i.file_path ?? i.path ?? i.Path ?? i.absolute_path
    if (typeof p !== 'string' || path.basename(p.trim()) !== file) continue
    const list = i.edits ?? i.Edits
    const all = i.content ?? i.Content ?? i.file_text
    if (Array.isArray(list)) list.forEach(swap)
    else if (typeof all === 'string') text = all
    else swap(i)
  }
  return text
}
// The command a call runs, as one string: null when it isn't one.
export function commandOf(c) {
  const v = c?.input?.command ?? c?.input?.cmd ?? c?.input?.CommandLine ?? (typeof c?.input === 'string' && !/^\*\*\* /m.test(c.input) ? c.input : null)
  if (typeof v === 'string') return v
  // (Codex's: ["bash", "-lc", "..."].)
  return Array.isArray(v) && v.length === 3 && /^(?:.*\/)?(?:ba|z|da)?sh$/.test(String(v[0])) && /^-l?c$/.test(String(v[1])) ? String(v[2]) : Array.isArray(v) ? v.join(' ') : null
}

// ---------- A command, read ----------
// Simple commands one after another (a line each, or && or ;), quoted as sh does: [{ words, to, how,
// doc }] (to: the file its output goes to; how: '>' or '>>'; doc: its here-document). null when there's
// anything else in it.
const MOST = 200_000
export function readCommand(cmd) {
  const s = String(cmd)
  if (s.length > MOST) return null
  const out = []
  let cur = { words: [], to: null, how: null, doc: null }
  const docs = [] // here-documents this line began: [{ cur, end, quoted }]
  let i = 0
  const done = () => { if (cur.words.length || cur.to || cur.doc != null) out.push(cur); cur = { words: [], to: null, how: null, doc: null } }
  // One word from i: { text, quoted } or null (something here that isn't plain words).
  const word = () => {
    let text = '', quoted = false
    while (i < s.length && !/[\s;&|<>()]/.test(s[i])) {
      const ch = s[i]
      if (ch === "'") { const e = s.indexOf("'", i + 1); if (e < 0) return null; text += s.slice(i + 1, e); i = e + 1; quoted = true; continue }
      if (ch === '"') {
        i++; quoted = true
        while (i < s.length && s[i] !== '"') {
          if (s[i] === '$' || s[i] === '`' || s[i] === '!') return null
          if (s[i] === '\\' && /["\\$`\n]/.test(s[i + 1] || '')) { if (s[i + 1] !== '\n') text += s[i + 1]; i += 2; continue }
          text += s[i++]
        }
        if (s[i] !== '"') return null
        i++
        continue
      }
      if (ch === '\\') { if (s[i + 1] == null) return null; if (s[i + 1] !== '\n') text += s[i + 1]; i += 2; continue }
      if (/[$`*?[\]{}~!]/.test(ch)) return null
      text += ch; i++
    }
    return { text, quoted }
  }
  while (i < s.length) {
    const ch = s[i]
    if (ch === '\n') {
      done(); i++
      for (const d of docs.splice(0)) {
        const at = i
        let end = -1
        for (let j = i; j <= s.length;) { const e = s.indexOf('\n', j); const line = s.slice(j, e < 0 ? s.length : e); if (line === d.end) { end = j; i = e < 0 ? s.length : e + 1; break } if (e < 0) break; j = e + 1 }
        if (end < 0) return null
        const body = s.slice(at, end)
        if (!d.quoted && /[$`\\]/.test(body)) return null
        d.cur.doc = body
      }
      continue
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue }
    if (ch === '#') { while (i < s.length && s[i] !== '\n') i++; continue }
    if (ch === ';') { if (s[i + 1] === ';') return null; done(); i++; continue }
    if (ch === '&') { if (s[i + 1] !== '&') return null; done(); i += 2; continue }
    if (ch === '<') {
      if (s[i + 1] !== '<' || s[i + 2] === '<' || s[i + 2] === '-') return null
      i += 2
      while (s[i] === ' ') i++
      const w = word()
      if (!w || !w.text) return null
      docs.push({ cur, end: w.text, quoted: w.quoted })
      continue
    }
    if (ch === '>') {
      const how = s[i + 1] === '>' ? '>>' : '>'
      i += how.length
      if (/[&|(]/.test(s[i] || '')) return null
      while (s[i] === ' ') i++
      const w = word()
      if (!w || !w.text || cur.to) return null
      Object.assign(cur, { to: w.text, how })
      continue
    }
    if (/[|()]/.test(ch)) return null
    if (/^2>\s*\/dev\/null(?=[\s;&]|$)/.test(s.slice(i, i + 40))) { i += /^2>\s*\/dev\/null/.exec(s.slice(i, i + 40))[0].length; continue }
    const w = word()
    if (!w) return null
    cur.words.push(w.text)
  }
  if (docs.length) return null
  done()
  return out
}
const READS = new Set(['cat', 'head', 'tail', 'grep', 'egrep', 'fgrep', 'rg', 'wc', 'ls', 'diff', 'stat', 'less', 'test', '[', 'file', 'cksum', 'md5', 'shasum'])
// The text as a command leaves it, for this file: the same when it only reads it; null when it can't
// be followed.
export function afterCommand(text, cmd, file) {
  const is = (w) => typeof w === 'string' && path.basename(w) === file
  if (!String(cmd).includes(file)) return text
  const list = readCommand(cmd)
  if (!list) return null
  for (const c of list) {
    const name = path.basename(c.words[0] || '')
    const rest = c.words.slice(1)
    const into = is(c.to)
    if (!into && !rest.some(is)) { if ([...c.words, c.to, c.doc].some((w) => String(w ?? '').includes(file))) return null; continue }
    if (into) {
      let said = null
      if (name === 'echo' && !rest.some((w) => w.includes('\\'))) { const bare = rest[0] === '-n'; if (/^-[eE]/.test(rest[0] || '')) return null; said = (bare ? rest.slice(1) : rest).join(' ') + (bare ? '' : '\n') } else if (name === 'printf') said = printed(rest)
      else if (name === 'cat' && c.doc != null && (!rest.length || (rest.length === 1 && rest[0] === '-'))) said = c.doc
      if (said == null) return null
      text = c.how === '>>' ? text + said : said
      continue
    }
    if (name === 'tee' && c.doc != null) {
      const more = rest[0] === '-a'
      const files = more ? rest.slice(1) : rest
      if (files.length !== 1) return null
      text = more ? text + c.doc : c.doc
      continue
    }
    if (name === 'sed') {
      const next = sedded(text, rest, is)
      if (next == null) return null
      text = next
      continue
    }
    if (!READS.has(name)) return null
  }
  return text
}
function printed([format, ...args]) {
  if (typeof format !== 'string') return null
  const parts = format.split(/(%s|%%|\\n|\\t)/)
  if (parts.some((p, i) => i % 2 === 0 && /[%\\]/.test(p))) return null
  const takes = parts.filter((p) => p === '%s').length
  let out = ''
  let i = 0
  do { for (const p of parts) out += p === '%s' ? args[i++] ?? '' : p === '%%' ? '%' : p === '\\n' ? '\n' : p === '\\t' ? '\t' : p } while (takes && i < args.length)
  return out
}
// sed in place, on a text: s and d, on every line, one line, a range of them, or those that match.
function sedded(text, args, is) {
  let place = false, ere = false
  const scripts = []
  const files = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-E' || a === '-r') { ere = true; continue }
    if (a === '-n') return args.includes('-i') || args.some((x) => /^-i./.test(x)) ? null : text // (it prints)
    if (a === '-e') { scripts.push(args[++i] ?? ''); continue }
    if (/^-[Er]?i/.test(a) || a === '--in-place') {
      if (/^-[Er]/.test(a)) ere = true
      place = true
      // (macOS's: -i '' or -i .bak.)
      if ((a === '-i' || a === '-Ei') && (args[i + 1] === '' || /^\.\w+$/.test(args[i + 1] || ''))) i++
      continue
    }
    if (a.startsWith('-')) return null
    if (!scripts.length && !files.length && !args.includes('-e')) { scripts.push(a); continue }
    files.push(a)
  }
  if (!place) return text
  if (files.length !== 1 || !is(files[0]) || !scripts.length) return null
  const steps = scripts.flatMap((x) => x.split('\n').map((l) => stepOf(l.trim(), ere)))
  if (steps.some((x) => !x)) return null
  const ends = text.endsWith('\n')
  const lines = (ends ? text.slice(0, -1) : text).split('\n')
  if (lines.some((l) => l.length > 5000)) return null
  const out = []
  const open = new Set()
  lines.forEach((line, n) => {
    let l = line
    for (const st of steps) {
      if (l == null) break
      const last = n === lines.length - 1
      const hit = (a) => (a === '$' ? last : typeof a === 'number' ? a === n + 1 : a.test(l))
      let on = true
      if (st.to != null) { if (open.has(st)) { on = true; if (typeof st.to === 'number' ? n + 1 >= st.to : hit(st.to)) open.delete(st) } else { on = hit(st.at); if (on && !(typeof st.to === 'number' && st.to <= n + 1) && !last) open.add(st) } } else if (st.at != null) on = hit(st.at)
      if (st.not) on = !on
      if (!on) continue
      l = st.cut ? null : l.replace(st.re, st.put)
    }
    if (l != null) out.push(l)
  })
  return out.length ? out.join('\n') + (ends ? '\n' : '') : ''
}
function stepOf(script, ere) {
  let s = script.replace(/;$/, '')
  const st = {}
  const addr = () => {
    let m
    if ((m = /^\d+/.exec(s))) { s = s.slice(m[0].length); return Number(m[0]) }
    if (s[0] === '$') { s = s.slice(1); return '$' }
    if (s[0] === '/') { const p = part(s, 1, '/'); if (!p) return null; s = s.slice(p.end + 1); return patternOf(p.text, ere, '') }
    return undefined
  }
  const a = addr()
  if (a === null) return null
  if (a !== undefined) { st.at = a; if (s[0] === ',') { s = s.slice(1); const b = addr(); if (b == null) return null; st.to = b } }
  s = s.trimStart()
  if (s[0] === '!') { st.not = true; s = s.slice(1).trimStart() }
  if (s === 'd') return { ...st, cut: true }
  if (s[0] !== 's' || !s[1] || /[\s\w\\]/.test(s[1])) return null
  const d = s[1]
  const from = part(s, 2, d)
  const to = from && part(s, from.end + 1, d)
  if (!to) return null
  const flags = s.slice(to.end + 1).trim()
  if (!/^g?$/.test(flags)) return null
  const re = patternOf(from.text, ere, flags)
  const put = putOf(to.text)
  return re && put != null ? { ...st, re, put } : null
}
// From i to the next d that isn't escaped: { text, end }. (An escaped d is d.)
function part(s, i, d) {
  let text = ''
  for (; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === d) { text += d === '/' || /[#|,:@!]/.test(d) ? d : `\\${d}`; i++; continue }
    if (s[i] === '\\') { text += s[i] + (s[i + 1] ?? ''); i++; continue }
    if (s[i] === d) return { text, end: i }
    text += s[i]
  }
  return null
}
const CLASS = { space: '\\s', digit: '0-9', alpha: 'A-Za-z', alnum: 'A-Za-z0-9', upper: 'A-Z', lower: 'a-z', blank: ' \\t' }
// sed's pattern as JavaScript has it: null for what isn't the same in both, and for one that could take
// for ever on a long line (more than two things repeated, or a group repeated).
function patternOf(p, ere, flags) {
  if (p.length > 2000 || !p) return null
  let out = ''
  let repeats = 0
  let depth = 0
  for (let i = 0; i < p.length; i++) {
    const c = p[i]
    if (c === '[') {
      let j = i + 1
      let set = '['
      if (p[j] === '^') { set += '^'; j++ }
      if (p[j] === ']') { set += '\\]'; j++ }
      for (; j < p.length && p[j] !== ']'; j++) {
        const m = p[j] === '[' && /^\[:(\w+):\]/.exec(p.slice(j))
        if (m) { if (!CLASS[m[1]]) return null; set += CLASS[m[1]]; j += m[0].length - 1; continue }
        set += /[\\[]/.test(p[j]) ? `\\${p[j]}` : p[j]
      }
      if (p[j] !== ']') return null
      out += `${set}]`
      i = j
      continue
    }
    let op = null, lit = null
    if (c === '\\') {
      const n = p[++i]
      if (n == null) return null
      if (!ere && /[(){}+?|]/.test(n)) op = n
      else if (/[1-9nt]/.test(n)) return null
      else if (/[wWsSbB]/.test(n)) { out += `\\${n}`; continue } else if (/\w/.test(n)) return null
      else lit = n
    } else if (ere ? /[(){}+?|*.^$]/.test(c) : /[*.^$]/.test(c)) op = c
    else lit = c
    if (lit != null) { out += lit.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'); continue }
    if (op === '^') { if (i !== 0) return null; out += '^'; continue }
    if (op === '$') { if (i !== p.length - 1) return null; out += '$'; continue }
    if (op === '(') { depth++; out += '('; continue }
    if (op === ')') { depth--; if (depth < 0) return null; out += ')'; continue }
    if (op === '{' || op === '}') return null
    if (/[*+?]/.test(op)) {
      if (!out || /[(|^]$/.test(out) || out.endsWith(')') || /[*+?]$/.test(out.replace(/\\./g, ''))) return null
      if (op !== '?' && ++repeats > 2) return null
      out += op
      continue
    }
    out += op // . and |
  }
  if (depth) return null
  try { return new RegExp(out, flags.includes('g') ? 'g' : '') } catch { return null }
}
function putOf(r) {
  let out = ''
  for (let i = 0; i < r.length; i++) {
    const c = r[i]
    if (c === '&') out += '$&'
    else if (c === '$') out += '$$'
    else if (c === '\\') { const n = r[++i]; if (n == null) return null; if (/[1-9]/.test(n)) out += `$${n}`; else if (n === 'n') return null; else if (/[a-zA-Z0]/.test(n)) return null; else out += n === '$' ? '$$' : n } else out += c
  }
  return out
}
