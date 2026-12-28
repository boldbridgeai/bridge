// A program that wants the port the app's server is on, for server-keep.mjs: it tries for it without a
// pause, so it has it the moment the server is gone, then answers everything as a web server would and
// writes down what it's sent.
//   node squat.cjs <port> <file> <ms it keeps the port>
// In the file: BOUND, then each request (JSON: its method, path, headers and body).
const fs = require('node:fs')
const http = require('node:http')

const [port, file, ms] = process.argv.slice(2)
const said = (l) => fs.appendFileSync(file, `${l}\n`)
const server = http.createServer((q, s) => {
  let body = ''
  q.on('data', (d) => { body += d }).on('error', () => {}).on('end', () => {
    said(JSON.stringify({ m: q.method, u: q.url, h: q.headers, body: body.slice(0, 200) }))
    s.writeHead(200, { 'content-type': 'application/json' })
    s.end('{"ok":true}')
  })
})
const want = () => server.listen(Number(port), '127.0.0.1')
server.on('error', () => setImmediate(want))
server.on('listening', () => { said('BOUND'); setTimeout(() => { said('LEFT'); process.exit(0) }, Number(ms)) })
setTimeout(() => process.exit(1), 60_000)
want()
