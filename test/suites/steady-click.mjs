// A click while the page moves (src/steadyclick.js), in the browser named by BRIDGE_TEST_BROWSER.
// Parts of the page come as their answers do; one that pushed the sidebar down between the press and
// the release had the click land beside the agent pressed, which didn't open (or, by touch, on the
// one that had come into its place). Here something comes in above the list the moment it's pressed:
//   the agent pressed opens, by mouse and by touch, and not its neighbour;
//   a press dragged off it opens nothing; a plain click opens it once.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, noServiceWorker, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('steady-click')
const kit = await startKit('steady-click')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b } = await browser()
const open = async (phone = false) => {
  const v = await page(b, kit.url, { phone, mode: 'light', before: (c) => noServiceWorker(c) })
  await v.p.evaluate(() => { window.__opened = []; window.addEventListener('click', (e) => { const r = e.target.closest?.('.tab-main, .tile, .aline'); if (r) window.__opened.push(r.innerText.split('\n')[0]) }) })
  return v
}
// Something `px` tall comes in above the agents at the next press.
const pushed = (p, px, sel) => p.evaluate(({ px, sel }) => window.addEventListener('pointerdown', () => { const d = document.createElement('div'); d.style.height = `${px}px`; d.style.flex = 'none'; d.id = 'came'; const at = document.querySelector(sel); at.parentElement.insertBefore(d, at) }, { capture: true, once: true }), { px, sel })
const opened = (p) => p.evaluate(() => window.__opened.splice(0))
const mid = async (l) => { const r = await l.boundingBox(); return [r.x + r.width / 3, r.y + r.height / 2] }
try {
  await kit.api('/setup', { name: 'Tester' })
  await until(async () => (await kit.api('/agents/catalog')).some((a) => a.kind === 'claude' && a.installed), 20000, 300)
  const dir = path.join(kit.home, 'pay')
  fs.mkdirSync(dir, { recursive: true })
  for (const label of ['alpha', 'bravo', 'charlie']) await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label, newSpace: label, prompt: 'busy 1' })
  const { p, ctx, errors } = await open()
  const row = (name) => p.locator('.rail .tab-main', { hasText: name }).first()
  await row('charlie').waitFor({ timeout: 20000 })
  await sleep(4000) // (what comes after the first screen is in)

  await row('alpha').click()
  ok((await opened(p)).join() === 'alpha', 'a plain click opens it, once')

  for (const px of [40, 160]) {
    await pushed(p, px, '.rail-spaces')
    const [x, y] = await mid(row('bravo'))
    await p.mouse.move(x, y)
    await p.mouse.down()
    await sleep(90)
    await p.mouse.up()
    const got = await opened(p)
    ok(got.join() === 'bravo', `the list pushed down ${px} px during a press: the agent pressed opens`, got)
    ok(!!(await until(async () => (await p.locator('.composer textarea').count()) > 0, 8000, 100)), 'and its Chat shows')
    await p.evaluate(() => document.getElementById('came')?.remove())
    await row('alpha').click()
    await opened(p)
  }

  await pushed(p, 60, '.rail-spaces')
  const [x, y] = await mid(row('bravo'))
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + 60, y + 4, { steps: 4 })
  await p.mouse.up()
  ok(!(await opened(p)).includes('bravo'), 'a press dragged off it opens nothing')
  ok(errors.length === 0, 'no page errors', errors)
  await ctx.close()

  // By touch, on the phone's Agents list.
  const ph = await open(true)
  await ph.p.locator('.tabbar button', { hasText: 'Agents' }).first().tap()
  const tile = (name) => ph.p.locator('.tile, .aline', { hasText: name }).first()
  await tile('charlie').waitFor({ timeout: 20000 })
  await sleep(2500)
  // (In the order they're listed: whichever finished last is first, and the third is behind the tab bar.)
  const tops = await Promise.all(['alpha', 'bravo', 'charlie'].map(async (n) => ({ n, box: await tile(n).boundingBox() })))
  const [{ box: one }, { n: second }] = tops.sort((a, z) => a.box.y - z.box.y)
  const list = await ph.p.evaluate(() => { const e = document.querySelector('.tile, .aline'); let x = e; while (x.parentElement && x.parentElement.querySelectorAll('.tile, .aline').length < 3) x = x.parentElement; x.parentElement.id = 'the-list'; return x.parentElement.className })
  await opened(ph.p)
  await pushed(ph.p, Math.round(one.height + 8), '#the-list')
  const [tx, ty] = await mid(tile(second))
  await ph.p.touchscreen.tap(tx, ty)
  const got = await until(async () => { const o = await opened(ph.p); return o.length ? o : null }, 3000, 100)
  ok(got?.length === 1 && got[0].startsWith(second), 'by touch, the list pushed down by one row: the one tapped opens, not its neighbour', { got, list })
  await ph.ctx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
