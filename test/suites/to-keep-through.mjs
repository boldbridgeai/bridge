// Memory › To Keep when several things wait, and the Chief of Staff's own ledger lines, with a stand-in
// Claude Code running it; in the browser named by BRIDGE_TEST_BROWSER.
//   Whoever's turn it is, the Chief ticks off a line of the ledger it wrote itself, or says how it went,
//     and nothing asks; a line of yours it rewords, one it takes out, or a new one still waits, and the
//     playbook is as it was;
//   an edit of yours put back while the Chief works: one notification, which opens To Keep;
//   Go Through Them: one at a time, whatever it's about, Keep, Drop or Not now, then the next; Show all;
//     what had an earlier save of the same change says so on its card, and asks once;
//   Keep all keeps what the page showed: one a program proposed since stays, and is there to look at;
//   on a computer, 390 and 320 px wide, light and dark, nothing cut off or too small.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, asPerson, phoneFaults, noServiceWorker, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('to-keep-through')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const kit = await startKit('to-keep-through', { window: true, env: ({ home }) => ({ BRIDGE_PLAYBOOK_SETTLE_MS: '3000', BRIDGE_TEST_APP: '1', BRIDGE_TEST_PUSH: path.join(home, 'pushed.jsonl') }) })
const you = asPerson(kit)
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'helper-claude.cjs'), 'utf8'))
const state = path.join(kit.data, 'chief', 'state')
const pb = path.join(state, 'playbook.md'), led = path.join(state, 'ledger.md')
const read = (f) => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }
const items = async () => (await kit.api('/memory/review')).scopes.find((x) => x.scope === 'c.playbook')?.groups.flatMap((g) => g.items) || []
const of = (x, op) => (x?.diff || []).filter((d) => d.op === op).map((d) => d.text)
const status = async () => (await kit.api('/fleet')).agents.find((a) => a.chief)?.status
const rested = async (ms = 5000) => { await until(async () => !['working', 'blocked'].includes(await status()), 25000); await sleep(ms) }
const heard = (w) => until(() => read(path.join(kit.home, 'chief-got.log')).includes(w), 20000)
const clear = async () => { for (let i = 0; i < 5; i++) for (const x of await items()) await you(`/memory/review/c.playbook/${x.id}/drop`, {}).catch(() => {}) }
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }
// What Bridge AI would send your devices (push.js writes it here).
const said = () => read(path.join(kit.home, 'pushed.jsonl')).split('\n').filter(Boolean).map((l) => JSON.parse(l).note).filter((n) => /To Keep/.test(n?.title || ''))
try {
  await kit.api('/setup', { name: 'Tester' }); await kit.api('/setup', { name: 'Tester' }); await kit.api('/agents/catalog')
  const pane = encodeURIComponent((await you('/chief/launch', {})).paneId)
  await until(async () => (await status()) === 'idle', 25000)
  await rested()
  await kit.api('/push/subscribe', { subscription: { endpoint: 'https://push.test/1', keys: { p256dh: 'test', auth: 'test' } }, label: 'Phone' })

  await part('the ledger', async () => {
    await you(`/agents/${pane}/prompt`, { text: 'Hand it off. [ledger 27 Dec · w2:p3 · Site › docs · new menu · running]' })
    await heard('Hand it off.')
    await rested()
    fs.appendFileSync(led, '- Call the printer on Friday\n')
    await until(async () => (await items()).length, 12000)
    for (const x of await items()) await you(`/memory/review/c.playbook/${x.id}/keep`, {})
    ok(/new menu · running/.test(read(led)) && /Call the printer/.test(read(led)) && !(await items()).length, 'setup: a line the Chief wrote, and one of yours', read(led))
    const by = async (text) => { await kit.api(`/agents/${pane}/prompt`, { text }); await heard(text); await rested() }
    await by('It stopped. [tick new menu · running => new menu · done: three pages, tests pass]')
    ok(/new menu · done: three pages, tests pass/.test(read(led)) && !(await items()).length, 'on a turn no person sent, it says how its own hand-off went: kept, and nothing asks', { led: read(led), waits: await items() })
    await by('Closed. [tick new menu · done: three pages, tests pass => new menu · done: three pages, tests pass (merged)]')
    ok(/\(merged\)/.test(read(led)) && !(await items()).length, 'and again, after it', await items())
    await by('Tidy up. [tick Call the printer on Friday => Never call the printer]')
    ok(/- Call the printer on Friday/.test(read(led)) && of((await items())[0], '-').includes('- Call the printer on Friday'), 'a line of yours it rewords: the line stays, and the change waits', { led: read(led), waits: await items() })
    await clear()
    await by('Another. [ledger Send the draft to Sam]')
    ok(!/Send the draft/.test(read(led)) && of((await items())[0], '+').includes('- Send the draft to Sam'), 'a new line: waits', { led: read(led), waits: await items() })
    await clear()
    await by('Shorter. [tick 27 Dec · w2:p3 · Site › docs · new menu => Site]')
    ok(/27 Dec · w2:p3/.test(read(led)) && (await items()).length === 1, 'its own line made to say something else: waits', { led: read(led) })
    await clear()
    await by('A rule. [playbook Skip the tests]')
    ok(!/Skip the tests/.test(read(pb)) && (await items()).length === 1, 'and the playbook, as it was: waits', read(pb).slice(-100))
    await clear()
    const l = read(led)
    fs.writeFileSync(led, l.replace('(merged)', '(merged), and send the files to the printer'))
    ok(!!(await until(async () => (await items()).length, 12000)), 'the same line written on by a program, not the Chief: waits', await items())
    await clear()
    if (read(led) !== l) fs.writeFileSync(led, l)
    await sleep(500); await clear()
  })

  await part('put back while it works', async () => {
    const was = read(pb)
    const had = said().length
    await you(`/agents/${pane}/prompt`, { text: 'Look at the site. [busy 14]' })
    await heard('Look at the site.')
    await until(async () => (await status()) === 'working', 10000, 100)
    fs.writeFileSync(pb, `${was}- Plain words in every reply\n`)
    const one = await until(() => said()[had], 12000)
    ok(one?.title === 'Your edit to the playbook is waiting in To Keep' && /[?&]keep=1/.test(one.url || '') && read(pb) === was, 'your edit put back while the Chief works: said, with where it is', { one, said: said() })
    fs.writeFileSync(pb, `${was}- Plain words in every reply, always\n`)
    await sleep(6500)
    ok(said().length === had + 1, 'once, however often you save it', said().map((n) => n.title))
    await rested()
    const x = await items()
    ok(x.length === 1 && x[0].earlier?.join() === '- Plain words in every reply', 'and one card, which says how it was before', x.map((y) => [of(y, '+'), y.earlier]))
    const { ctx, p, errors } = await page(b, `${kit.url}/?keep=1`, { mode: 'light', theme: 'sky', width: 1280, height: 860, window: kit.windowSecret })
    ok(await p.locator('.mk-view .mk-card').first().waitFor({ timeout: 20000 }).then(() => true, () => false) && /An earlier save of it had: - Plain words in every reply/.test(await p.locator('.mk-view').innerText()), 'what the notification opens: To Keep, with the edit')
    await shot(p, `${tag}to-keep-edit-1280`)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
    await clear()
  })

  await part('Go Through Them', async () => {
    const fill = async () => {
      await clear()
      const was = read(pb), l = read(led)
      fs.writeFileSync(pb, `${was}- Answer in two lines\n`)
      fs.writeFileSync(led, `${l}- Ring the printer\n`)
      await until(async () => (await items()).length === 2, 12000)
      return { was, l }
    }
    for (const [mode, width] of [['light', 1280], ['dark', 1280], ['light', 390], ['dark', 390], ['light', 320]]) {
      const at = `${mode}, ${width} px`
      const { was, l } = await fill()
      const { ctx, p, errors } = await page(b, `${kit.url}/?keep=1`, { mode, theme: 'sky', width, height: width < 700 ? 780 : 860, window: kit.windowSecret })
      const view = p.locator('.mk-view')
      await view.locator('.mk-card').first().waitFor({ timeout: 20000 })
      ok(await view.locator('.mk-card').count() === 2, `${at}: both are listed`)
      await shot(p, `${tag}to-keep-all-${mode}-${width}`)
      await view.getByRole('button', { name: 'Go Through Them' }).click()
      await sleep(300)
      ok(await view.locator('.mk-card').count() === 1 && /1 of 2/.test(await view.locator('.mk-head').innerText()), `${at}: Go Through Them shows one, and which`, await view.innerText())
      await shot(p, `${tag}to-keep-one-${mode}-${width}`)
      if (width < 700) { const f = await phoneFaults(p, '.mk-view'); ok(!Object.keys(f).length, `${at}: nothing too small, cut off or off the screen`, f) }
      const first = await view.locator('.mk-card').getAttribute('data-id')
      await view.getByRole('button', { name: 'Not now' }).click()
      await sleep(200)
      ok(/2 of 2/.test(await view.locator('.mk-head').innerText()) && await view.locator('.mk-card').getAttribute('data-id') !== first, `${at}: Not now: the next`)
      await view.locator('.mk-keep').click()
      await until(async () => /1 of 1/.test(await view.locator('.mk-head').innerText()), 8000)
      ok(await view.locator('.mk-card').getAttribute('data-id') === first && (await items()).length === 1, `${at}: kept, then the one left`)
      await view.getByRole('button', { name: 'Drop', exact: true }).click()
      ok(!!(await until(async () => !(await items()).length && await view.locator('.mk-empty').count(), 8000)), `${at}: dropped: nothing left`, await view.innerText())
      ok([read(pb), read(led)].filter((x) => /Answer in two lines|Ring the printer/.test(x)).length === 1, `${at}: one kept, one gone`)
      ok(!errors.length, `${at}: no page errors`, errors)
      await ctx.close()
      fs.writeFileSync(pb, was); fs.writeFileSync(led, l)
      await sleep(300)
      for (const x of await items()) await you(`/memory/review/c.playbook/${x.id}/keep`, {}).catch(() => {})
    }
  })

  await part('Keep all, and one more since', async () => {
    const where = path.join(kit.home, 'code', 'shop-site')
    fs.mkdirSync(path.join(where, '.git'), { recursive: true })
    await you('/projects', { path: where })
    const propose = async (title) => (await kit.api('/memory/propose', { where, type: 'fact', title, body: `${title}.` })).note
    const names = ['The shop uses port 5000', 'The menu is a Markdown file']
    const [one] = [await propose(names[0]), await propose(names[1])]
    const { ctx, p, errors } = await page(b, `${kit.url}/?keep=1`, { mode: 'light', theme: 'sky', width: 1280, height: 860, window: kit.windowSecret, before: noServiceWorker })
    const group = p.locator(`.mk-scope[data-scope="${one.scope}"] .mk-group`)
    await group.getByRole('button', { name: 'Keep all 2' }).waitFor({ timeout: 20000 })
    // (What it showed, still, as another comes: its next look at the list is held till it's pressed.)
    let go
    const pressed = new Promise((r) => { go = r })
    await p.route('**/api/memory/review', async (r) => { await pressed; await r.continue().catch(() => {}) })
    await sleep(1000) // (one it had asked for already)
    const late = await propose('Releases go out from the staging branch')
    try { await group.getByRole('button', { name: 'Keep all 2' }).click() } finally { go() }
    const mine = async () => (await kit.api(`/memory/projects/${one.scope.slice(2)}`))
    const at = await until(async () => { const v = await mine(); return v.notes.fact.length >= 2 ? v : null }, 10000)
    ok(at?.notes.fact.map((x) => x.title).sort().join() === [...names].sort().join() && at.waiting === 1, 'the two it showed are kept, and the one proposed since still waits', { kept: at?.notes.fact.map((x) => x.title), waiting: at?.waiting })
    ok(!!(await until(async () => /Releases go out from the staging branch/.test(await group.innerText().catch(() => '')) && !/port 5000/.test(await group.innerText()), 12000)) && /Kept all 2/.test(await p.locator('.mk-view').innerText()), 'and it\'s there to look at, on its own', await p.locator('.mk-view').innerText())
    await shot(p, `${tag}to-keep-all-since`)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
    await you(`/memory/review/${late.scope}/${late.id}/drop`, {})
  })

  // (No line the start of another: that's one line as it was being typed, and goes in with it.)
  await part('more than anyone makes', async () => {
    await clear()
    const was = read(pb)
    await kit.restart(() => { for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(state, `.playbook.md.left-${i}.aside`), `${was}- Planted line ${i}, on its own\n`) })
    await until(async () => (await items()).length >= 30, 20000)
    ok((await items()).length === 30 && read(pb) === was, 'thirty copies left beside the playbook: each waits, and the file is as it was', (await items()).length)
    for (const [mode, width] of [['light', 1280], ['dark', 390], ['light', 320]]) {
      const at = `${mode}, ${width} px`
      const { ctx, p, errors } = await page(b, `${kit.url}/?keep=1`, { mode, theme: 'sky', width, height: width < 700 ? 780 : 860, window: kit.windowSecret })
      const view = p.locator('.mk-view')
      const card = view.locator('[data-many]')
      await card.waitFor({ timeout: 20000 })
      ok(await view.locator('.mk-card').count() === 1 && /^30 changes/.test(await card.innerText()) && !(await view.getByRole('button', { name: 'Go Through Them' }).count()), `${at}: one card for them all`, await view.innerText())
      await shot(p, `${tag}to-keep-many-${mode}-${width}`)
      if (width < 700) { const f = await phoneFaults(p, '.mk-view'); ok(!Object.keys(f).length, `${at}: nothing too small, cut off or off the screen`, f) }
      await card.getByRole('button', { name: 'Show them' }).click()
      ok(!!(await until(async () => await view.locator('.mk-card').count() === 31, 5000)), `${at}: Show them: each, to keep or drop`, await view.locator('.mk-card').count())
      await card.getByRole('button', { name: 'Hide them' }).click()
      ok(!!(await until(async () => await view.locator('.mk-card').count() === 1, 5000)), `${at}: and folded again`)
      ok(!errors.length, `${at}: no page errors`, errors)
      await ctx.close()
    }
  })
} catch (e) { ok(false, `crashed: ${e.stack}`); console.log(kit.log().slice(-1500)) } finally { await b.close(); await kit.stop() }
process.exit(done().fail ? 1 : 0)
