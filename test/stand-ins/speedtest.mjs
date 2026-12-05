// A stand-in for Cloudflare's speed test (speed.cloudflare.com), on this computer, so no test
// sends anything to Cloudflare: GET /__down?bytes=N answers N bytes, POST /__up takes what's sent,
// each with a Server-Timing of its own (cfRequestDuration), as the real ones do. rate: bytes a
// second it sends and takes (paced, so a test sees a speed and how far it's got; 0: as fast as it
// can); fail: answer every request with 503. hits: what was asked, by path.
import http from 'node:http'

export async function startSpeedtest({ rate = 0, fail = false } = {}) {
  const hits = { down: 0, up: 0, ping: 0 }
  const pace = (n) => (rate ? new Promise((ok) => setTimeout(ok, (n / rate) * 1000)) : null)
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x')
    if (fail) { res.writeHead(503); res.end(); return }
    if (u.pathname === '/__down') {
      const n = Math.max(0, Math.min(3e8, Number(u.searchParams.get('bytes')) || 0))
      if (n === 0) hits.ping++
      else hits.down++
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': n, 'server-timing': 'cfRequestDuration;dur=1.2', 'cache-control': 'no-store' })
      const chunk = Buffer.alloc(Math.min(n, 65536), 0x30)
      let left = n
      while (left > 0 && !res.destroyed) {
        const k = Math.min(left, chunk.length)
        if (!res.write(chunk.subarray(0, k))) await new Promise((ok) => res.once('drain', ok))
        left -= k
        await pace(k)
      }
      res.end()
      return
    }
    if (u.pathname === '/__up' && req.method === 'POST') {
      hits.up++
      for await (const b of req) await pace(b.length)
      res.writeHead(200, { 'content-type': 'text/plain', 'server-timing': 'cfRequestDuration;dur=1.5' })
      res.end('ok')
      return
    }
    res.writeHead(404); res.end()
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${server.address().port}`, hits, set: (o) => { if ('rate' in o) rate = o.rate; if ('fail' in o) fail = o.fail }, stop: () => new Promise((ok) => { server.closeAllConnections?.(); server.close(() => ok()) }) }
}
