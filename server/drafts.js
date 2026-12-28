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
export const forget = (pane) => { panes.delete(pane); yours.delete(pane) }

// ---------- What you typed there yourself ----------
// Your own typing in a Chief of Staff's terminal since its last Enter (index.js typesIn), so a line you
// sent there is known as yours, as one from Chat is (agentmemory.js wentIn). Nothing else that may be in the
// box is in it: a line with more in it than that (one brought back with ↑, a name Tab completed) isn't the
// line its log has, and so isn't known.
const yours = new Map() // pane -> { s: its characters, at: the caret, paste: inside one }
const LONGEST = 100_000
// eslint-disable-next-line no-control-regex
const RAW = /\x1b\[20[01]~|\x1b\r|\x1b(?:\[[0-?]*[ -/]*[@-~]|[\]P^_][^\x07\x1b]*(?:\x07|\x1b\\)|O.|.)?|[\s\S]/gu
const RAW_KEYS = { '\r': 'enter', '\n': 'shift+enter', '\x1b\r': 'shift+enter', '\x7f': 'backspace', '\b': 'backspace', '\x03': 'ctrl+c', '\x15': 'ctrl+u', '\x01': 'home', '\x05': 'end', '\x1b[D': 'left', '\x1bOD': 'left', '\x1b[C': 'right', '\x1bOC': 'right', '\x1b[H': 'home', '\x1bOH': 'home', '\x1b[F': 'end', '\x1bOF': 'end' }
// The lines sent by these steps: { text } (one character, or a paste), { keys } and { raw }, the bytes
// of a terminal's socket.
export function yourLines(pane, steps = []) {
  const b = yours.get(pane) || { s: [], at: 0, paste: false }
  const out = []
  const put = (t) => {
    const after = b.s.splice(b.at)
    for (const c of t) if (b.s.length < LONGEST) b.s.push(c)
    b.at = b.s.length
    for (const c of after) b.s.push(c)
  }
  const clear = () => { b.s = []; b.at = 0 }
  const press = (k) => {
    if (k === 'enter') {
      const line = b.s.join('')
      clear()
      if (line.trim()) out.push(line)
      // (What answered a question before it, "1" or "y", went to that and isn't in the line.)
      for (let i = 1; i <= 3 && /^[0-9yn]+$/i.test(line.slice(0, i)) && line.slice(i).trim(); i++) out.push(line.slice(i))
      // (A \ before Enter is a new line, not a send.)
      if (line.endsWith('\\')) put(`${line.slice(0, -1)}\n`)
    } else if (k === 'backspace') { if (b.at) b.s.splice(--b.at, 1) } else if (k === 'left') b.at = Math.max(0, b.at - 1)
    else if (k === 'right') b.at = Math.min(b.s.length, b.at + 1)
    else if (k === 'home' || k === 'ctrl+a') b.at = 0
    else if (k === 'end' || k === 'ctrl+e') b.at = b.s.length
    else if (k === 'ctrl+c' || k === 'ctrl+u') clear()
    else if (k === 'shift+enter' || k === 'alt+enter') put('\n')
    else if (k === 'space') put(' ')
    else if ([...k].length === 1) put(k)
  }
  for (const st of steps) {
    if (typeof st?.text === 'string') put(st.text)
    for (const k of Array.isArray(st?.keys) ? st.keys : []) press(String(k).length === 1 ? String(k) : String(k).toLowerCase())
    for (const c of typeof st?.raw === 'string' ? st.raw.match(RAW) || [] : []) {
      if (c === '\x1b[200~' || c === '\x1b[201~') b.paste = c === '\x1b[200~'
      else if (b.paste) put(c)
      else if (RAW_KEYS[c]) press(RAW_KEYS[c])
      else if (c >= ' ') put(c)
    }
  }
  yours.set(pane, b)
  return out
}
