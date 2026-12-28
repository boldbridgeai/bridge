// What only you may do, in a browser, where Bridge AI can't tell it's you; in the browser named by
// BRIDGE_TEST_BROWSER.
//   A phone that paired, in a tab beside the app: no Keep there, but where to, with Open in Bridge AI,
//     at your devices.
//   Setting up a bot in a tab beside the app: said at the top, before the chat, that Create and its tokens are done in
//     Bridge AI's own window, with Open in Bridge AI, which opens it there; nothing of it in the window.
//   Where there's no app (a server started in a terminal): Create, and a bot's tokens, take a code it
//     shows in that terminal, typed on the page, and then go on by themselves; a wrong one doesn't, five
//     wrong ones end it, a program can't type it, and the page isn't asked again for a while. Started
//     without a terminal: a phone paired with it, and it says so.
//   On a computer, 390 and 320 px wide, light and dark.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, startRelay, checks, until, sleep, browser, page, shot, asPerson, rawFetch, phoneFaults } from '../lib/harness.mjs'
import { botKit } from '../lib/bots.mjs'
import { linkAs } from '../lib/linkclient.mjs'

const { ok, done } = checks('in-a-tab')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const kits = []
let slack = null
const model = await startModel('in-a-tab')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }
const tried = (p) => p.then((r) => ({ status: 200, r }), (e) => ({ status: e.status, code: e.j?.code, said: e.message }))
const useModel = async (k) => {
  await k.api('/setup', { name: 'Tester' })
  await k.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await k.api('/settings', { studio: { model: 'openai:gpt-5' } }, 'PATCH')
}
const draftOn = async (k, name) => {
  const r = await k.api('/bots/assist', { text: `A bot called ${name} that answers about prices`, platform: 'slack', who: 'me' })
  await until(async () => (await k.api(`/bots/${r.bot.id}/assist`)).proposal, 20000)
  return r.bot.id
}
const openIt = async (p, id) => {
  await p.locator('.topbar, .tabbar').first().waitFor({ timeout: 20000 })
  await until(async () => { await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-bot', { detail: { id: x } })), id); return p.locator('.bc').first().waitFor({ timeout: 2500 }).then(() => true, () => false) }, 20000, 200)
}
let relay = null
try {
  await part('a tab beside the app', async () => {
    relay = await startRelay('in-a-tab')
    const made = await botKit('in-a-tab', { env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_TEST_APP: '1', BRIDGE_COMPUTER_NAME: 'Desk' } } })
    slack = made.slack
    kits.push(made.kit)
    const kit = made.kit
    await useModel(kit)
    const id = await draftOn(kit, 'Atlas')
    for (const [mode, width] of [['light', 1280], ['dark', 1280], ['light', 390], ['dark', 390], ['light', 320]]) {
      const at = `${mode}, ${width} px`
      const { ctx, p, errors } = await page(b, kit.url, { mode, theme: 'sky', width, height: width < 700 ? 780 : 860 })
      await openIt(p, id)
      const note = p.locator('.bc [data-in-app-first]')
      ok(await note.waitFor({ timeout: 10000 }).then(() => true, () => false) && /The last steps, Create and its connection's tokens, are done in Bridge AI's own window/.test(await note.innerText()), `${at}: said before the chat that the last steps are done in Bridge AI`)
      const y = await p.evaluate(() => [document.querySelector('.bc [data-in-app-first]')?.getBoundingClientRect().bottom, document.querySelector('.bc .bc-msgs')?.getBoundingClientRect().top])
      ok(y[0] <= y[1] + 1, `${at}: at the top, above the chat`, y)
      if (width < 700) { const f = await phoneFaults(p, '.bc'); ok(!Object.keys(f).length, `${at}: nothing too small, cut off or off the screen`, f) }
      await shot(p, `${tag}in-a-tab-note-${mode}-${width}`)
      if (mode === 'light' && width === 1280) {
        await note.getByRole('button', { name: 'Open in Bridge AI' }).click()
        ok(!!(await until(() => /\[fix dry-run\] open Bridge AI/.test(kit.log()), 8000)), `${at}: Open in Bridge AI opens it`)
      }
      ok(!errors.length, `${at}: no page errors`, errors)
      await ctx.close()
    }
    const { ctx, p } = await page(b, kit.url, { mode: 'light', theme: 'sky', width: 1280, height: 860, window: kit.windowSecret })
    await p.locator('.topbar').first().waitFor({ timeout: 20000 })
    await p.evaluate(() => { window.bridgeApp = { desktop: true, platform: 'darwin' } })
    await openIt(p, id)
    await sleep(1500)
    ok(!(await p.locator('[data-in-app-first]').count()), 'in the app\'s own window: nothing of it')
    await ctx.close()
    // A phone that paired, New.
    await until(async () => (await kit.api('/relay')).online, 20000)
    const phone = await linkAs(relay.url, { code: (await kit.api('/relay/pair', {})).pairing.code, name: 'Pocket', about: { name: 'Pocket' } })
    const fresh = async () => (await kit.api('/relay')).devices.find((d) => d.name === 'Pocket')?.fresh
    await until(fresh, 8000)
    const x = await page(b, kit.url, { mode: 'light', theme: 'sky', width: 1280, height: 860 })
    const row = x.p.locator('.ask-banner .new-device')
    await row.waitFor({ timeout: 20000 })
    await sleep(900)
    const open = row.getByRole('button', { name: 'Open in Bridge AI' })
    ok(await open.waitFor({ timeout: 10000 }).then(() => true, () => false) && await row.getByRole('button', { name: 'Keep', exact: true }).count() === 0 && /Keep it in the Bridge AI app on .+, or on a phone paired with it\./.test(await row.innerText()), 'a phone that paired, in the tab: no Keep that can\'t work, but where to keep it, with Open in Bridge AI', await row.innerText())
    await shot(x.p, `${tag}in-a-tab-keep-1280`)
    const opened = () => kit.log().match(/\[fix dry-run\] open Bridge AI/g)?.length || 0
    const were = opened()
    await open.click()
    ok(!!(await until(() => opened() > were, 8000)) && await fresh() === true, 'which opens it there; the phone is still New', { fresh: await fresh() })
    await x.ctx.close()
    phone.close?.()
  })

  await part('no app, in a terminal', async () => {
    const kit = await startKit('in-a-tab-term', { config: { trials: { 'slack-bot': true } }, env: { BRIDGE_TEST_TERMINAL: '1' } })
    kits.push(kit)
    await useModel(kit)
    const tab = asPerson(kit, { cookieOnly: true })
    const codes = () => [...kit.log().matchAll(/type this code there: (\w{4} \w{4})/g)].map((m) => m[1])
    const id = await draftOn(kit, 'Atlas')
    const rev = (await kit.api(`/bots/${id}/assist`)).rev
    const prog = await tried(kit.api(`/bots/${id}/create`, { rev }))
    ok(prog.status === 403 && prog.code === 'person' && !codes().length, 'Create from a program: refused, and no code shown', prog)
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky', width: 1280, height: 860 })
    await openIt(p, id)
    ok(!(await p.locator('[data-in-app-first]').count()), 'with no app to open, no word of one')
    await p.locator('.bc-proposal .btn.primary').first().click({ timeout: 15000 })
    const line = p.locator('[data-terminal-code]')
    ok(await line.waitFor({ timeout: 10000 }).then(() => true, () => false) && /Type the code Bridge AI on .+ shows in the terminal it runs in/.test(await line.innerText()) && codes().length === 1, 'Create pressed: a code in the terminal, and a place to type it', { line: await line.innerText().catch(() => null), codes: codes().length })
    ok(!(await kit.api('/bots')).bots.find((x) => x.id === id && !x.draft), 'and nothing made yet')
    await sleep(400)
    await shot(p, `${tag}in-a-tab-code-light-1280`)
    const wrong = 'WRNG 2222'
    await line.locator('input').fill(wrong)
    await line.getByRole('button', { name: 'Go on' }).click()
    ok(!!(await until(async () => /isn't the code shown/.test(await line.innerText()), 5000)) && (await kit.api(`/bots/${id}`)).draft, 'a wrong one: said, and nothing made')
    ok((await tried(kit.api('/terminal-code', { code: codes()[0] }))).status === 403, 'a program can\'t type it')
    await line.locator('input').fill(codes()[0].toLowerCase())
    await line.getByRole('button', { name: 'Go on' }).click()
    ok(!!(await until(async () => !(await kit.api(`/bots/${id}`)).draft, 15000)) && !(await line.count()), 'the right one: made, by itself, and the line goes', await kit.api(`/bots/${id}`).then((x) => x.draft))
    // The same page again: not asked for a while.
    const n = codes().length
    const res = await p.evaluate(async (x) => { const mod = performance.getEntriesByType('resource').length; const r = await fetch(`/api/bots/${x}/tokens`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ appToken: 'xapp-test', botToken: 'xoxb-test' }) }); return { status: r.status, code: (await r.json()).code, mod: mod > 0 } }, id)
    ok(res.status === 403 && res.code === 'terminalCode', 'its tokens, sent by something else in that browser: asked for a code of its own', res)
    ok(codes().length === n + 1, 'which is a new one', codes().length)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
    // Whoever asks is shown the same code, no try of a program's uses it up, and what it gives is for what was asked.
    const NOTHING = { appToken: '', botToken: '' } // (refused by itself, once it's let in)
    const from = (to, body, pass) => rawFetch(`${kit.url}/api${to}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: `${kit.cookie.name}=${kit.cookie.value}`, ...(pass ? { 'x-bridge-code': pass } : {}) }, body: JSON.stringify(body) }).then(async (r) => { const j = await r.json().catch(() => ({})); return { status: r.status, code: j.code, ask: j.ask } })
    const last = codes().at(-1).replace(' ', '')
    const bad = '22222222'
    const theirs = await from(`/bots/${id}/tokens`, NOTHING)
    const yours = await from(`/bots/${id}/tokens`, NOTHING)
    ok(theirs.ask && yours.ask && codes().length === n + 1, 'asked for twice: one code', { theirs, yours, shown: codes().length - n })
    const tries = []
    for (let i = 0; i < 20; i++) tries.push(await tried(tab('/terminal-code', { code: bad, ask: theirs.ask })))
    ok(tries.every((r) => r.status === 400 && r.code === 'codeWrong'), 'twenty wrong ones: each said to be', tries.map((r) => r.code))
    ok((await tried(tab('/terminal-code', { code: last }))).status === 409, 'and the code by itself, from who wasn\'t asked for it, is nothing')
    const pass = (await tried(tab('/terminal-code', { code: last, ask: yours.ask }))).r?.pass
    ok(!!pass, 'and yours still works', pass)
    const spare = await draftOn(kit, 'Ledger')
    const beacon = (await kit.api('/bots', { name: 'Beacon', description: 'Prices' })).id
    const uses = { it: await from(`/bots/${id}/tokens`, NOTHING, pass), other: await from(`/bots/${beacon}/tokens`, NOTHING, pass), else: await from(`/bots/${spare}/create`, { rev: 1 }, pass), again: (await tried(tab('/terminal-code', { code: last, ask: yours.ask }))).status }
    ok(uses.it.code !== 'terminalCode' && uses.other.code === 'terminalCode' && uses.else.code === 'terminalCode' && uses.again === 409, 'for that bot\'s tokens, and nothing else; the code is good once', uses)
    const shown = kit.log()
    ok(/is asked, on its page or with bridge-ai in a terminal, to set its tokens \(Atlas\)\./.test(shown) && / to make a bot from its draft \(Ledger\)\./.test(shown) && /for that and nothing else/.test(shown), 'the terminal says what for, and which bot')
    for (const [mode, width] of [['dark', 1280], ['light', 390], ['dark', 390], ['light', 320]]) {
      const other = await draftOn(kit, `Tally ${width}`)
      const x = await page(b, kit.url, { mode, theme: 'sky', width, height: width < 700 ? 780 : 860 })
      await openIt(x.p, other)
      await x.p.locator('.bc-proposal .btn.primary').first().click({ timeout: 15000 })
      const l = x.p.locator('[data-terminal-code]')
      ok(await l.waitFor({ timeout: 10000 }).then(() => true, () => false), `${mode}, ${width} px: the place to type it`)
      await sleep(400)
      if (width < 700) { const f = await phoneFaults(x.p, '[data-terminal-code]'); ok(!Object.keys(f).length, `${mode}, ${width} px: nothing too small, cut off or off the screen`, f) }
      await shot(x.p, `${tag}in-a-tab-code-${mode}-${width}`)
      await l.getByRole('button', { name: 'Not now' }).click()
      ok(!!(await until(async () => !(await l.count()), 4000)) && /Type the code/.test(await x.p.locator('.bc').innerText()), `${mode}, ${width} px: Not now: gone, and the chat says why it isn't made`)
      await x.ctx.close()
    }
    // A program asking over and over, by bots there aren't and an address spelled another way, uses up nothing.
    const at = codes().length
    const flood = []
    for (let i = 0; i < 30; i++) flood.push((await from(i % 2 ? `/bots/made-up-${i}/tokens` : `/bots/${beacon}/${'tokens'.replace(/./g, (c, j) => ((i >> (j % 5)) & 1 ? c.toUpperCase() : c))}`, NOTHING)).code)
    const mine = await from(`/bots/${await draftOn(kit, 'Yours')}/create`, { rev: 1 })
    ok(codes().length <= at + 3 && mine.code === 'terminalCode' && !!(await tried(tab('/terminal-code', { code: codes().at(-1), ask: mine.ask }))).r?.pass, 'a program that asks for many, over and over: a code or two, and yours comes at once', { flood, shown: codes().length - at, mine })
  })

  await part('no app and no terminal', async () => {
    const kit = await startKit('in-a-tab-none', { config: { trials: { 'slack-bot': true } }, env: { BRIDGE_TEST_TERMINAL: '' } })
    kits.push(kit)
    await kit.api('/setup', { name: 'Tester' })
    const x = await kit.api('/bots', { name: 'Atlas' })
    const r = await tried(asPerson(kit, { cookieOnly: true })(`/bots/${x.id}/tokens`, { appToken: 'xapp-test', botToken: 'xoxb-test' }))
    ok(r.status === 403 && r.code === 'person' && /on a phone paired with .+, or in its own page with a code when Bridge AI runs in a terminal/.test(r.said) && !/type this code/.test(kit.log()), 'started without a terminal: no code written where a program could read it, and it says what to do', r)
  })
} catch (e) { ok(false, `crashed: ${e.stack}`) } finally {
  await b.close()
  for (const k of kits) await k.stop()
  await slack?.stop?.()
  await relay?.stop?.()
  await model.stop?.()
}
process.exit(done().fail ? 1 : 0)
