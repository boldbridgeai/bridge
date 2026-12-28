// Bridge AI's server as the desktop app sees it, for server-keep.mjs: it answers /api/health and proves
// itself with the secret of the start it was given (desktop/windowauth.js proof), and has a page. The
// secret: KEPT_LAUNCH, or on the pipe the built app hands its server (fd 3). How it behaves, from
// kept.json in its data folder (BRIDGE_HOME) as it starts:
//   crash    ends with an error before it listens
//   delay    ms before it listens
//   deaf     doesn't end when it's asked to (SIGTERM)
//   slowEnd  ms it takes to end once asked, answering meanwhile
//   noFeed   no feed (/api/events is refused)
//   before   it takes no cookie of its own start
//   never    it listens and answers nothing
//   terminal a terminal open in it (this: node-pty's folder)
// SIGUSR2: from its second answer on, it's slow to say what it is (/api/health), twice.
// Each start goes in kept.log there, with its pid (and in term.log as it's asked to end), and the cookie its page is asked for with in cookies.log.
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

const HOME = process.env.BRIDGE_HOME
const PORT = Number(process.env.BRIDGE_PORT)
const how = (() => { try { return JSON.parse(fs.readFileSync(path.join(HOME, 'kept.json'), 'utf8')) } catch { return {} } })()
const launch = process.env.KEPT_LAUNCH || (() => { try { return JSON.parse(fs.readFileSync(Number(process.env.BRIDGE_WINDOW_FD), 'utf8')).launch } catch { return null } })()
fs.appendFileSync(path.join(HOME, 'kept.log'), `${process.pid}\n`)
let slow = 0
process.on('SIGUSR2', () => { slow = 3 })
if (how.terminal) require(how.terminal).spawn('/bin/sh', ['-c', 'sleep 600'], { name: 'xterm', cols: 80, rows: 24 })
process.on('SIGTERM', () => { fs.appendFileSync(path.join(HOME, 'term.log'), `${process.pid}\n`); if (!how.deaf) setTimeout(() => process.exit(0), how.slowEnd || 0) })
if (how.crash) process.exit(1)
const mac = (s) => crypto.createHmac('sha256', String(launch)).update(s).digest('base64url')
setTimeout(() => {
  http.createServer((q, s) => {
    const u = new URL(q.url, 'http://x')
    if (how.never) return undefined
    const json = (o) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)) }
    // (in: whether it was let in with the cookie of this start, desktop/apitoken.js. before: one from
    // before there was such a cookie.)
    const cookie = /bridge-ai-\d+=([\w-]+)/.exec(q.headers.cookie || '')?.[1]
    const said = (o) => (slow && slow-- < 3 ? void setTimeout(json, 2000, o) : json(o))
    if (u.pathname === '/api/health') return said({ ok: true, in: !how.before && !!cookie && cookie === crypto.createHmac('sha256', String(launch)).update('bridge-ai window cookie').digest('base64url'), bundled: true, version: how.version || '0.0.0', build: null, pid: process.pid })
    // (As server/windowkey.js answers it: over this connection, by both its ends.)
    if (u.pathname === '/api/window/proof') return json({ mac: mac(`bridge-ai server 2\n${u.searchParams.get('n')}\n${q.socket.localAddress}:${q.socket.localPort}\n${q.socket.remotePort}`) })
    if (u.pathname === '/api/events' && how.noFeed) { s.writeHead(503); return s.end() }
    if (u.pathname === '/api/events') { s.writeHead(200, { 'content-type': 'text/event-stream' }); return s.write(': here\n\n') }
    if (u.pathname === '/') { fs.appendFileSync(path.join(HOME, 'cookies.log'), `${cookie || 'none'}\n`); s.writeHead(200, { 'content-type': 'text/html' }); return s.end('<title>Bridge AI</title>') }
    s.writeHead(404, { 'content-type': 'application/json' })
    s.end('{}')
  }).listen(PORT, '127.0.0.1')
}, how.delay || 0)
