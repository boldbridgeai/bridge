// A terminal client attached to a pane (`bridge-ai attach`): raw keystrokes in, the pane's output
// out, like `tmux attach` or `herdr session attach`. While a client is attached the pane takes its
// size; when the last one leaves it goes back to the default. Built-in runtime only.
import { WebSocketServer } from 'ws'
import { ENTERS } from './runtime/origin.js'

// hold(req, pane, data): settles, or throws why what's typed waits (index.js inputHold: an answer to
// what the agent waits on, or shift+tab, while an agent has this screen): it's dropped, and the
// terminal told why (held).
// line(pane, by, fn): fn types something with Enter in it, a line to what runs there. by: who opened
// the terminal, as pass said for what the page showed it was given (index.js attach-pass): the app's own
// window, a kept phone; else null, a program for all that can be told.
export function attachHandler(rt, { hold = async () => {}, pass = () => null, line = (pane, by, fn) => fn() } = {}) {
  const wss = new WebSocketServer({ noServer: true })
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://x')
    const m = url.pathname.match(/^\/api\/panes\/([^/]+)\/attach$/)
    const cols = Math.max(20, Math.min(500, Number(url.searchParams.get('cols')) || 120))
    const rows = Math.max(5, Math.min(300, Number(url.searchParams.get('rows')) || 40))
    // history=1: what scrolled off the top too, so the app's terminal can scroll back through it.
    const history = url.searchParams.get('history') === '1'
    let link
    try {
      link = rt.attach(decodeURIComponent(m[1]), { cols, rows, history },
        (data) => { if (ws.readyState === 1) ws.send(data) },
        () => { if (ws.readyState === 1) { ws.send(JSON.stringify({ type: 'exit' })); ws.close() } })
    } catch (e) {
      ws.send(JSON.stringify({ type: 'error', message: e.message }))
      return ws.close()
    }
    const pane = decodeURIComponent(m[1])
    // (In order: each waits for the one before it to be checked.)
    let chain = Promise.resolve()
    let by = null
    let tail = '' // (what came just before: an Enter may come in two parts)
    const enters = (d) => { const hit = ENTERS.test(tail + d); tail = hit ? '' : (tail + d).slice(-24); return hit }
    const put = (d) => {
      chain = chain.then(() => hold(req, pane, d)).then(() => (enters(d) ? line(pane, by, () => link.write(d)) : link.write(d)), (e) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'held', message: e.message })) }).catch(() => {})
    }
    ws.on('message', (raw) => {
      const msg = raw.toString()
      if (msg.startsWith('{"type":')) {
        try {
          const j = JSON.parse(msg)
          if (j.type === 'resize') return link.resize(j.cols | 0, j.rows | 0)
          if (j.type === 'input') return put(String(j.data))
          if (j.type === 'pass') { by = pass(pane, String(j.pass || '')) || by; return }
        } catch { /* literal input */ }
      }
      put(msg)
    })
    ws.on('close', () => link.detach())
  })
  return (req, socket, head) => {
    if (!/^\/api\/panes\/[^/]+\/attach(\?|$)/.test(req.url)) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  }
}
