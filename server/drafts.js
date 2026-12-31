// What you've typed in each agent's terminal and not sent yet, as Bridge AI sees it go by: its
// Terminal tab (index.js /panes/:pane/input), a terminal attached to it (attach.js) and its keys
// route. For an agent whose input box Bridge AI can't read (Antigravity CLI), so that a model menu's
// pick is never pasted onto the end of a half-typed message (models.js): typed since the last Enter
// or Ctrl+C there, and since a message from Bridge AI last went in, is a draft. Only what Bridge AI
// sees: with herdr, typed in herdr's own window, it isn't (models.js asks rt.name).
const panes = new Map() // pane -> { open: typed since the last send, at }

// Keys and text as they came, in order: { text } (a paste or raw bytes) and { keys: ['enter', …] }.
export function typed(pane, steps = []) {
  let open = panes.get(pane)?.open || false
  let any = false
  for (const st of steps) {
    if (typeof st?.text === 'string') {
      // Raw bytes: an escape sequence (an arrow, a focus report) types nothing; Enter or Ctrl+C ends
      // what was typed; anything else printable starts or goes on with it.
      const s = st.text.replace(/\x1b\[20[01]~/g, '').replace(/\x1b(?:\[[0-9;?]*[ -/]*[@-~]|O.|.)/g, '') // eslint-disable-line no-control-regex
      for (const c of s) {
        if (c === '\r' || c === '\n' || c === '\x03' || c === '\x15') { open = false; any = true } else if (c >= ' ' && c !== '\x7f') { open = true; any = true }
      }
    }
    for (const k of Array.isArray(st?.keys) ? st.keys : []) {
      const key = String(k).toLowerCase()
      if (key === 'enter' || key === 'ctrl+c' || key === 'ctrl+u') { open = false; any = true } else if (key.length === 1) { open = true; any = true }
    }
  }
  if (any) panes.set(pane, { open, at: Date.now() })
}
// A message from Bridge AI went in (pasted, then Enter): whatever was there went with it.
export const sent = (pane) => { panes.set(pane, { open: false, at: Date.now() }); yours.delete(pane) }
// Something typed there and not sent, as far as Bridge AI has seen.
export const drafting = (pane) => !!panes.get(pane)?.open
export const forget = (pane) => { panes.delete(pane); yours.delete(pane); pasting.delete(pane) }

// ---------- What you typed there yourself ----------
// Your own typing in a Chief of Staff's terminal since its last Enter (index.js typesIn), so a line you
// sent there is known as yours, as one from Chat is (agentmemory.js wentIn). Nothing else that may be in the
// box is in it: a line with more in it than that (one brought back with ↑, a name Tab completed) isn't the
// line its log has, and so isn't known. Nor is one changed by keys that aren't followed here: undo, Alt+Y,
// Ctrl+S, an editor of its own (Ctrl+G), Vim's.
// The keys that change a line do nearly the same in each agent. Where they differ, the box is kept each way
// it may be (WAYS), and each is a line you typed: how far back a word goes, whether Esc twice empties it, and
// whether what's cut several times in a row comes back as one.
const yours = new Map() // pane -> { boxes: [{ way, s: its characters, at: the caret, cut, cuts, cutting }], paste: inside one, esc: when }
const LONGEST = 100_000
const MOST = 9 // boxes at once
const NEAR = 2000 // characters looked through for a word
const ESC_MS = 800
const CUT = '`~!@#$%^&*()\\-=+\\[{\\]}\\\\|;:\'",.<>/?'
const WORD = new Intl.Segmenter(undefined, { granularity: 'word' })
// (A run of letters with no spaces in it, as Chinese is written, is several words.)
const lastWord = (run) => [...WORD.segment(run)].at(-1)?.segment || ''
const firstWord = (run) => [...WORD.segment(run)][0]?.segment || ''
const endOf = (re) => (s) => { const m = re.exec(s); return m ? lastWord(m[1]) + m[2] : s }
const startOf = (re) => (s) => { const m = re.exec(s); return m ? m[1] + firstWord(m[2]) : s }
const space = (s) => /\S*\s*$/.exec(s)[0]
// back, on: what's before, or after, the caret to the start or the end of a word. cutBack: Ctrl+W's.
const WAYS = [
  // Claude Code (code.claude.com/docs/en/interactive-mode): letters and digits, and Ctrl+W to the last space.
  { back: endOf(/([\p{L}\p{N}\p{M}]+)([^\p{L}\p{N}\p{M}]*)$/u), on: startOf(/^([^\p{L}\p{N}\p{M}]*)([\p{L}\p{N}\p{M}]+)/u), cutBack: space, esc: true },
  // Codex (codex-rs/tui textarea.rs): to a space, or where a word and its punctuation meet.
  { back: endOf(new RegExp(`([${CUT}]+|[^\\s${CUT}]+)(\\s*)$`, 'u')), on: startOf(new RegExp(`^(\\s*)([${CUT}]+|[^\\s${CUT}]+)`, 'u')) },
  // To a space, as others have it.
  { back: space, on: (s) => /^\s*\S*/.exec(s)[0] },
]
// eslint-disable-next-line no-control-regex
const RAW = /\x1b\[20[01]~|\x1b\r|\x1b\x1b?\[[0-?]*[ -/]*[@-~]|\x1b(?:[\]P^_][^\x07\x1b]*(?:\x07|\x1b\\)|O.|[^\x1b])?|[\s\S]/gu
const CSI = /^\x1b(\x1b?)\[(\d*)(?::\d*)*(?:;(\d+)(?::(\d+))?)?(?:;(\d+))?([A-Za-z~])$/ // eslint-disable-line no-control-regex
const NAMED = { 8: 'backspace', 9: 'tab', 13: 'enter', 27: 'esc', 32: 'space', 127: 'backspace' }
const MOVES = { D: 'left', C: 'right', H: 'home', F: 'end' }
const TILDES = { 1: 'home', 3: 'delete', 4: 'end', 7: 'home', 8: 'end' }
const held = (key, mod) => ((mod & 4) ? `ctrl+${key}` : (mod & 10) ? `alt+${key}` : (mod & 1) && key === 'enter' ? 'shift+enter' : key)
// The key some bytes of a terminal's are, by the names the keys route has ('' for one that isn't followed).
function keyOf(c) {
  if (c === '\x1b\r') return 'shift+enter'
  if (c === '\r') return 'enter'
  if (c === '\n') return 'shift+enter'
  if (c === '\x7f') return 'backspace'
  // (Ctrl+Backspace on Windows, Ctrl+H elsewhere.)
  if (c === '\b') return process.platform === 'win32' ? 'alt+backspace' : 'backspace'
  if (c === '\x1b') return 'esc'
  if (c.length === 1 && c < ' ') return `ctrl+${String.fromCharCode(c.charCodeAt(0) + 96)}`
  if (!c.startsWith('\x1b')) return c === ' ' ? 'space' : c
  const m = CSI.exec(c)
  if (m) {
    const [, esc, n, mod, event, code, end] = m
    if (event === '3') return '' // (let go)
    const mods = Math.max(0, (Number(mod) || 1) - 1) | (esc ? 2 : 0)
    // A key by its number: as kitty has them (CSI 119;5u), or xterm (CSI 27;5;119~).
    const by = end === 'u' ? n : end === '~' && n === '27' ? code : null
    if (by) return held(NAMED[by] || String.fromCodePoint(Math.min(Number(by), 0x10ffff)), mods)
    return MOVES[end] ? held(MOVES[end], mods) : end === '~' && TILDES[n] ? held(TILDES[n], mods) : ''
  }
  if (/^\x1bO[DCHF]$/.test(c)) return MOVES[c[2]] // eslint-disable-line no-control-regex
  return c.length === 2 ? held(NAMED[c.charCodeAt(1)] || c[1], 2) : ''
}
// The other names some of them have.
const SAME = { 'ctrl+a': 'home', 'ctrl+e': 'end', 'ctrl+b': 'left', 'ctrl+f': 'right', 'ctrl+h': 'backspace', 'ctrl+d': 'delete', 'ctrl+m': 'enter', 'ctrl+j': 'shift+enter', 'alt+enter': 'shift+enter', 'alt+b': 'alt+left', 'ctrl+left': 'alt+left', 'alt+f': 'alt+right', 'ctrl+right': 'alt+right', 'ctrl+backspace': 'alt+backspace', 'alt+d': 'alt+delete', 'ctrl+delete': 'alt+delete' }
// Whether an Enter in these sends what's in the box: not a new line in it (Shift, Alt or Ctrl with Enter, or Ctrl+J), nor
// a line's end in what's pasted. (steps as yourLines has them, each piece as it's typed: a paste can come in several.)
const pasting = new Set() // the panes in one
export function sends(pane, steps = []) {
  let hit = false
  const key = (k) => { if (['enter', 'return'].includes(SAME[k] || k)) hit = true }
  for (const st of steps) {
    if (st?.text === '\r') hit = true
    for (const k of Array.isArray(st?.keys) ? st.keys : []) key(String(k).toLowerCase())
    for (const c of typeof st?.raw === 'string' ? st.raw.match(RAW) || [] : []) {
      if (c === '\x1b[200~') pasting.add(pane)
      else if (c === '\x1b[201~') pasting.delete(pane)
      else if (!pasting.has(pane)) key(c === '\x1bOM' ? 'enter' : keyOf(c)) // (a keypad's)
    }
  }
  return hit
}
const chars = (s) => [...s].length
// One sign back or on, as the box has it, whatever it's made of: an emoji with a skin tone, a family, a flag, a
// letter with its marks. How many of the box's characters that is, from the caret. (A plain letter with a plain
// one beside it is one; else the run of those that may belong together, looked at whole.)
const SIGN = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const PLAIN = /^[\n -~]$/
const RUN = 64
function sign(x, back) {
  const { s, at } = x
  if (back ? !at : at >= s.length) return 0
  if (back ? PLAIN.test(s[at - 1]) : at + 1 >= s.length || PLAIN.test(s[at + 1])) return 1
  let from = at
  let to = at
  if (back) { while (from > 0 && at - from < RUN && !PLAIN.test(s[from - 1])) from--; if (from > 0) from-- } else { to++; while (to < s.length && to - at < RUN && !PLAIN.test(s[to])) to++ }
  const signs = [...SIGN.segment(s.slice(from, to).join(''))]
  return chars(signs.at(back ? -1 : 0).segment)
}
// (In one go, wherever the caret is: a long paste, or a line typed fast, in front of a long one is as quick as at
// its end.)
function put(x, t) {
  const add = t.length === 1 ? [t] : [...t]
  const room = LONGEST - x.s.length
  if (add.length > room) add.length = Math.max(0, room)
  for (let i = 0; i < add.length; i += 10_000) x.s.splice(x.at + i, 0, ...add.slice(i, i + 10_000))
  x.at += add.length
}
// n characters cut, before the caret or after it, for Ctrl+Y.
function cut(x, n, back) {
  if (n <= 0) return
  const from = back ? x.at - n : x.at
  const t = x.s.splice(from, n).join('')
  x.at = from
  x.cuts = !x.cutting ? t : back ? t + x.cuts : x.cuts + t
  x.cut = t
}
const CUTS = /^(?:ctrl\+[ukw]|alt\+(?:backspace|delete))$/
// One key, in one box. Another box it may be as well comes back.
function press(x, k, twice) {
  const before = () => x.s.slice(Math.max(0, x.at - NEAR), x.at).join('')
  const after = () => x.s.slice(x.at, x.at + NEAR).join('')
  const start = () => x.at - 1 - x.s.lastIndexOf('\n', x.at - 1) // (of this line: how far back)
  const end = () => { const i = x.s.indexOf('\n', x.at); return (i < 0 ? x.s.length : i) - x.at }
  const way = WAYS[x.way]
  let other = null
  if (k === 'backspace') { const n = sign(x, true); x.at -= n; x.s.splice(x.at, n) } else if (k === 'delete') x.s.splice(x.at, sign(x, false))
  else if (k === 'left') x.at -= sign(x, true)
  else if (k === 'right') x.at += sign(x, false)
  else if (k === 'home') x.at -= x.at ? start() : 0
  else if (k === 'end') x.at += end()
  else if (k === 'alt+left') x.at -= chars(way.back(before()))
  else if (k === 'alt+right') x.at += chars(way.on(after()))
  else if (k === 'alt+backspace') cut(x, chars(way.back(before())), true)
  else if (k === 'ctrl+w') cut(x, chars((way.cutBack || way.back)(before())), true)
  else if (k === 'alt+delete') cut(x, chars(way.on(after())), false)
  // (At a line's own start or end, the new line there.)
  else if (k === 'ctrl+u') cut(x, x.at && (start() || 1), true)
  else if (k === 'ctrl+k') cut(x, Math.min(end() || 1, x.s.length - x.at), false)
  else if (k === 'ctrl+y') {
    if (x.cuts !== x.cut) { other = { ...x, s: [...x.s], cut: x.cuts, cutting: false }; put(other, x.cuts) }
    x.cuts = x.cut
    put(x, x.cut)
  } else if (k === 'ctrl+c' || (k === 'esc' && twice && way.esc)) { x.s = []; x.at = 0 }
  else if (k === 'shift+enter') put(x, '\n')
  else if (k === 'space') put(x, ' ')
  else if (chars(k) === 1 && k >= ' ') put(x, k)
  x.cutting = CUTS.test(k)
  return other
}
// The lines sent by these steps: { text } (one character, or a paste), { keys } and { raw }, the bytes
// of a terminal's socket.
export function yourLines(pane, steps = []) {
  const b = yours.get(pane) || { boxes: WAYS.map((_, way) => ({ way, s: [], at: 0, cut: '', cuts: '', cutting: false })), paste: false, esc: 0 }
  const out = new Set()
  const key = (name) => {
    const k = SAME[name] || name
    const twice = k === 'esc' && Date.now() - b.esc < ESC_MS
    b.esc = k === 'esc' && !twice ? Date.now() : 0
    if (k !== 'enter') {
      const more = b.boxes.map((x) => press(x, k, twice)).filter(Boolean)
      b.boxes = [...b.boxes, ...more].slice(0, MOST)
      return
    }
    const lines = b.boxes.map((x) => x.s.join(''))
    for (const line of lines) {
      if (line.trim()) out.add(line)
      // (What answered a question before it, "1" or "y", went to that and isn't in the line.)
      for (let i = 1; i <= 3 && /^[0-9yn]+$/i.test(line.slice(0, i)) && line.slice(i).trim(); i++) out.add(line.slice(i))
    }
    b.boxes = b.boxes.slice(0, WAYS.length)
    for (const [i, x] of b.boxes.entries()) {
      x.s = []; x.at = 0; x.cutting = false
      // (A \ before Enter is a new line, not a send.)
      if (lines[i].endsWith('\\')) put(x, `${lines[i].slice(0, -1)}\n`)
    }
  }
  const text = (t) => { b.esc = 0; for (const x of b.boxes) { put(x, t); x.cutting = false } }
  for (const st of steps) {
    if (typeof st?.text === 'string') text(st.text)
    const keys = (Array.isArray(st?.keys) ? st.keys : []).map((k) => (String(k).length === 1 ? String(k) : String(k).toLowerCase()))
    // (Option+Delete, as the Terminal tab sends it: Esc and Backspace at once.)
    for (let i = 0; i < keys.length; i++) if (keys[i] === 'esc' && keys[i + 1] === 'backspace') { key('alt+backspace'); i++ } else key(keys[i])
    // (What's inside a paste gathered, and put in once.)
    let pasted = ''
    const paste = () => { if (pasted) text(pasted); pasted = '' }
    for (const c of typeof st?.raw === 'string' ? st.raw.match(RAW) || [] : []) {
      if (c === '\x1b[200~' || c === '\x1b[201~') { paste(); b.paste = c === '\x1b[200~' }
      else if (b.paste) pasted += c
      else key(keyOf(c))
    }
    paste()
  }
  yours.set(pane, b)
  return [...out]
}
