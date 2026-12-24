// The app's own first files not coming (index.html), in the browser named by BRIDGE_TEST_BROWSER: the
// link to the computer dropped as the page opened, or its server was starting. One failure left the
// page empty for good, with nothing said. Now it loads again by itself, whether it was the entry file,
// one it needs, or its styles; it says so from the second time on, with Reload; and a page still empty
// after 20 s says that. A small window over other apps never shows the note.
import { startKit, checks, until, browser, page, shot, noServiceWorker } from '../lib/harness.mjs'

const { ok, done } = checks('first-load')
const kit = await startKit('first-load')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const drawn = (p) => p.evaluate(() => !!document.getElementById('root')?.childElementCount).catch(() => false)
const said = (p) => p.evaluate(() => document.getElementById('first-load')?.innerText || '').catch(() => '')
// A page whose files matching `re` are answered 502, the first `times` they're asked for.
async function open(re, times, { path = '', phone = true, mode = 'light', never = false } = {}) {
  const seen = { n: 0 }
  const o = await page(b, kit.url + path, { phone, mode, waitUntil: never ? 'commit' : 'load', before: async (ctx) => {
    await noServiceWorker(ctx)
    await ctx.route(re, (r) => { seen.n++; return never ? null : seen.n <= times ? r.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' }) : r.continue() })
  } })
  return { ...o, seen }
}
try {
  await kit.api('/setup', { name: 'Tester' })
  for (const [what, re] of [['the entry file', /\/assets\/index-[^/]*\.js$/], ['a file it needs', /\/assets\/react-dom-[^/]*\.js$/], ['its styles', /\/assets\/index-[^/]*\.css$/]]) {
    const { p, ctx, seen } = await open(re, 1)
    ok(!!(await until(() => drawn(p), 15000, 100)) && !!(await until(() => seen.n >= 2, 10000, 100)), `${what} failing once: the page comes back by itself`, { asked: seen.n, text: await said(p) })
    ok(!(await p.locator('#first-load').count()), `${what} failing once: no note left over the app`)
    await ctx.close()
  }
  for (const mode of ['light', 'dark']) {
    const { p, ctx, seen } = await open(/\/assets\/index-[^/]*\.js$/, 3, { mode })
    const note = await until(async () => /Trying again/.test(await said(p)) && await said(p), 10000, 50)
    ok(!!note && /Reload/.test(note), `${mode}: failing again and again, the page says so, with Reload`, note)
    await shot(p, `${tag}first-load-${mode}`)
    ok(!!(await until(() => drawn(p), 25000, 100)) && !(await said(p)), `${mode}: and opens once it comes`, seen.n)
    await ctx.close()
  }
  const slow = await open(/\/assets\/index-[^/]*\.js$/, 0, { never: true })
  ok(!!(await until(async () => /taking a while/.test(await said(slow.p)), 26000, 200)), 'nothing after 20 s: the page says so, with Reload', await said(slow.p))
  await slow.ctx.close()
  const float = await open(/\/assets\/index-[^/]*\.js$/, 2, { path: '/?float=1', phone: false })
  let shown = false
  const back = await until(async () => { shown ||= !!(await said(float.p)); return drawn(float.p) }, 15000, 50)
  ok(!!back && !shown, 'a small window over other apps comes back too, with no note', { back, shown })
  await float.ctx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
