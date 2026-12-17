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
export const sent = (pane) => panes.set(pane, { open: false, at: Date.now() })
// Something typed there and not sent, as far as Bridge AI has seen.
export const drafting = (pane) => !!panes.get(pane)?.open
export const forget = (pane) => panes.delete(pane)
