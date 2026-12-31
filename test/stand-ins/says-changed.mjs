// Loaded into a linked computer's server (needs-you.mjs, NODE_OPTIONS=--import): while the file
// BRIDGE_TEST_SAYS is there, it says that what waits on you there has changed (/api/machines/waits)
// every few milliseconds, as a broken one might. How often it was asked for its summary: one line each
// in BRIDGE_TEST_SAYS.asked.
import fs from 'node:fs'
import http from 'node:http'

const FLAG = process.env.BRIDGE_TEST_SAYS
if (FLAG && /server[\\/]index\.js$/.test(process.argv[1] || '')) {
  const emit = http.Server.prototype.emit
  http.Server.prototype.emit = function said(what, ...a) {
    const [req, res] = a
    const path = what === 'request' ? String(req.url).split('?')[0] : ''
    if (path === '/api/machines/summary') try { fs.appendFileSync(`${FLAG}.asked`, `${Date.now()}\n`) } catch { /* the kit's folder is gone */ }
    if (path === '/api/machines/waits') {
      const t = setInterval(() => { if (res.headersSent && !res.writableEnded && fs.existsSync(FLAG)) res.write('changed\n') }, 5)
      res.on('close', () => clearInterval(t))
    }
    return emit.call(this, what, ...a)
  }
}
