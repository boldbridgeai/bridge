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
const srv = http.createServer((q, r) => {
  if (q.url.startsWith('/held')) return
  if (q.url.startsWith('/gone.js')) return void q.socket.destroy()
  r.setHeader('content-type', 'text/html').end(q.url.startsWith('/blank') ? '<title>t</title><div id="root"></div><iframe src="/framed"></iframe><script src="/gone.js"></script>'
    : q.url.startsWith('/framed') ? "<p>Studio's screens</p>" : '<title>t</title><p>Loading your agents</p>')
})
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

  // A page with nothing on it, whose script didn't come, and another page in a frame of it.
  await p.goto(`${url}blank?key=secret-2`)
  e = await why(p.locator('#none').waitFor({ timeout: 8200 }))
  s = note(2)
  ok(/, 0 characters shown\)/.test(s) && /Drawn by the app: 0;/.test(s) && /didn't load: GET http:\/\/127\.0\.0\.1:\d+\/gone\.js \(/.test(s) && !/secret-/.test(s), 'a page with nothing on it: that the app drew nothing, and which script didn\'t come', s)
  ok(/\/framed: Studio's screens/.test(s), 'and what a frame of it shows', s)

  // Words typed as the box loses the focus: WebKit's go nowhere, with no error, so they're typed again.
  // A box that gets them and empties itself is the app's doing: typed once.
  await p.evaluate(() => {
    document.body.innerHTML = '<textarea id="shy"></textarea><textarea id="emptied"></textarea>'
    let n = 0
    const [shy, emptied] = document.querySelectorAll('textarea')
    shy.addEventListener('focus', () => { if (!n++) shy.blur() })
    window.typed = 0
    emptied.addEventListener('input', () => { window.typed++; emptied.value = '' })
  })
  await p.locator('#shy').fill('Skip the old ones')
  ok(await p.locator('#shy').inputValue() === 'Skip the old ones', 'words the test browser dropped are typed again', await p.locator('#shy').inputValue())
  await p.locator('#emptied').fill('Then the totals')
  ok(await p.evaluate(() => window.typed) === 1 && await p.locator('#emptied').inputValue() === '', 'and a box that empties itself is left as the app has it', await p.evaluate(() => window.typed))

  await p.evaluate(() => { setTimeout(() => { for (;;) { /* stopped */ } }, 0) })
  const from = Date.now()
  e = await why(p.locator('#none').click({ timeout: 8200 }))
  s = note(3)
  ok(e?.name === 'TimeoutError' && /the page didn't answer: no answer in 5 s/.test(s), 'a page that has stopped is said to have stopped', s)
  ok(Date.now() - from < 25000, 'and finding out doesn\'t hold the test up', Date.now() - from)
} finally {
  srv.closeAllConnections?.()
  srv.close()
  for (const f of mine()) fs.rmSync(path.join(dir, f), { force: true }) // made on purpose: not for the run's own
  await Promise.race([b.close(), new Promise((r) => setTimeout(r, 5000))])
}
process.exit(done().fail ? 1 : 0)
