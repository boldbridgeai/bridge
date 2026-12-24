// What a page was doing when a long wait ran out (test/lib/stuck.mjs): kept for a page that answers,
// one with a request still open and one that has stopped, and not for a short wait or for good.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { browser, checks, page, OUT } from '../lib/harness.mjs'

const { ok, done } = checks('stuck')
const dir = path.join(OUT, 'stuck')
const mine = () => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.startsWith(`stuck-${process.pid}-`))
const note = (n) => { try { return fs.readFileSync(path.join(dir, `stuck-${process.pid}-${n}.txt`), 'utf8') } catch { return '' } }
const srv = http.createServer((q, r) => { if (!q.url.startsWith('/held')) r.setHeader('content-type', 'text/html').end('<title>t</title><p>Loading your agents</p>') })
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${srv.address().port}/`
const { b } = await browser()
const why = (work) => work.then(() => null, (e) => e)
try {
  const { p } = await page(b, url)
  let e = await why(p.locator('#none').waitFor({ timeout: 500 }))
  ok(e?.name === 'TimeoutError' && !mine().length, 'a short wait that runs out keeps nothing', mine())

  await p.evaluate(() => { fetch('/held?key=secret-1').catch(() => {}); console.error('no agents yet') })
  e = await why(p.locator('#none').waitFor({ timeout: 8200 }))
  ok(e?.name === 'TimeoutError' && /#none/.test(e.message), 'a long wait still fails as it did', e?.message)
  let s = note(1)
  ok(/#none/.test(s) && /the page answered \(complete/.test(s) && /Loading your agents/.test(s), 'kept: what was waited for, and what the page showed', s)
  ok(/without an answer \(1\)/.test(s) && /GET http:\/\/127\.0\.0\.1:\d+\/held$/m.test(s) && !/secret-1/.test(s), 'and the request still open, without what follows its "?"', s)
  ok(/no agents yet/.test(s) && mine().includes(`stuck-${process.pid}-1.png`), 'and its last errors, and a picture', mine())

  await p.evaluate(() => { setTimeout(() => { for (;;) { /* stopped */ } }, 0) })
  const from = Date.now()
  e = await why(p.locator('#none').click({ timeout: 8200 }))
  s = note(2)
  ok(e?.name === 'TimeoutError' && /the page didn't answer: no answer in 5 s/.test(s), 'a page that has stopped is said to have stopped', s)
  ok(Date.now() - from < 25000, 'and finding out doesn\'t hold the test up', Date.now() - from)
} finally {
  srv.closeAllConnections?.()
  srv.close()
  for (const f of mine()) fs.rmSync(path.join(dir, f), { force: true }) // made on purpose: not for the run's own
  await Promise.race([b.close(), new Promise((r) => setTimeout(r, 5000))])
}
process.exit(done().fail ? 1 : 0)
