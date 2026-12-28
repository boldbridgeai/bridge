// An agent started on a model on this computer with too little memory free for it: asked first, in
// every place one can be started, in the browser named by BRIDGE_TEST_BROWSER, on a computer and a
// phone, with the stand-ins of local-agents.mjs. GPT-OSS 20B takes more than is free here; Gemma 4
// E4B, marked for Claude Code alone, fits.
//   New Agent (also from Open Models), Home and Hand Off: what it takes, what's free, that the
//     computer would slow down; Start Anyway, a smaller one that's marked for that agent if there is
//     one, and Not Now. Nothing has started until it's answered, Enter again doesn't answer it, and
//     another pick puts it away.
//   With enough free: it starts, and nothing is asked.
import fs from 'node:fs'
import path from 'node:path'
import { checks, until, sleep, browser, page, shot, phoneFaults, spills, withoutCutOff } from '../lib/harness.mjs'
import { openPicker, pickerSide } from '../lib/picker.mjs'
import { localKit, E4B, OSS } from '../lib/localagents.mjs'

const { ok, skip, done } = checks('local-agents-memory')
if (process.platform === 'win32') { skip('agents on a model on this computer', 'their stand-ins are shell scripts'); done(); process.exit(0) }
const kit = await localKit('local-agents-memory', { marks: { 'gemma-4-e4b': ['claude'], 'gpt-oss-20b': ['codex', 'claude'], 'gemma-4-e2b': [] }, machine: { freeMemGB: 7 } })
const { b, which } = await browser()
const openAgent = (p, id) => p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), id)
const TAKES = /^It takes about 15 GB of memory, and about \d+ GB is free now, so the computer would slow down\./
const agents = async () => (await kit.api('/fleet')).agents
try {
  const shop = kit.project('shop')
  fs.writeFileSync(path.join(kit.home, '.claude.json'), JSON.stringify({ projects: { [shop]: { hasTrustDialogAccepted: true } } }))
  await kit.api('/projects', { path: shop }).catch(() => {})
  const can = async (kind, model) => kit.api(`/local-agents/check?kind=${kind}&model=${model}`)
  const [forClaude, forCodex, fits] = [await can('claude', OSS), await can('codex', OSS), await can('claude', E4B)]
  ok(forClaude.short?.smaller?.id === 'gemma-4-e4b' && forCodex.short && !forCodex.short.smaller && !fits.short, 'a smaller one is offered only when it\'s marked for that agent', [forClaude.short, forCodex.short, fits.short])

  const { p, ctx, errors } = await page(b, kit.url, {})
  const ask = (at, scope) => at.locator(`${scope} .om-ask`)
  const buttons = (x) => x.locator('button').evaluateAll((l) => l.map((e) => e.innerText.trim()))
  // In the picker that's open: this model, under this agent.
  const choose = async (at, side, model) => { await pickerSide(at, side); await at.locator(`.mpk-item[data-model="${model}"]`).first().click(); await until(async () => !(await at.locator('.mpk').count()), 4000, 50) }

  // (Its own tab opens as it starts: waited for, or it would come up in the middle of what's next.)
  const shown = (at, text) => at.locator('.console').filter({ hasText: text }).first().waitFor({ timeout: 20000 })

  // ---------- New Agent, from Open Models ----------
  await openAgent(p, 'view:models')
  const oss = p.locator('.om-row').filter({ hasText: 'GPT-OSS 20B' }).first()
  await oss.locator('.om-open').click({ timeout: 20000 })
  await oss.locator('[data-om-agent]').click()
  const na = p.locator('.new-agent')
  await na.locator('[data-local-note]').waitFor({ timeout: 10000 })
  await sleep(500)
  ok(!(await ask(p, '.new-agent').count()) && !/GB/.test(await na.locator('[data-local-note]').innerText()), 'New Agent: nothing about memory until it\'s started')
  await na.locator('textarea').first().fill('say one')
  await na.locator('.na-dir input').fill(shop)
  await na.locator('textarea').first().focus()
  await p.keyboard.press('ControlOrMeta+Enter')
  await ask(p, '.new-agent').waitFor({ timeout: 8000 })
  ok(TAKES.test(await ask(p, '.new-agent').locator('p').innerText()) && (await buttons(ask(p, '.new-agent'))).join() === 'Start Anyway,Not Now', 'started with too little free, it asks: what it takes, what\'s free, and what to do', [await ask(p, '.new-agent').innerText()])
  await shot(p, `${which}-localmemory-new`)
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter')
  await sleep(1200)
  ok((await ask(p, '.new-agent').count()) === 1 && !(await agents()).length, 'nothing has started, and Enter again doesn\'t answer it')
  await ask(p, '.new-agent').getByRole('button', { name: 'Not Now' }).click()
  ok(await until(async () => !(await ask(p, '.new-agent').count()) && await na.locator('button[type=submit]').isVisible(), 4000) && (await na.locator('textarea').first().inputValue()) === 'say one' && !(await agents()).length, 'Not Now: as it was, with what you wrote')
  await na.locator('button[type=submit]').click()
  await ask(p, '.new-agent').waitFor({ timeout: 8000 })
  await openPicker(p, na.locator('.mpk-btn'))
  await choose(p, /Claude Code/, OSS)
  ok(await until(async () => !(await ask(p, '.new-agent').count()), 4000), 'another agent or model picked: the question is put away')
  await openPicker(p, na.locator('.mpk-btn'))
  await choose(p, /Codex/, OSS)
  await na.locator('button[type=submit]').click()
  await ask(p, '.new-agent').getByRole('button', { name: 'Start Anyway' }).click({ timeout: 8000 })
  const one = await until(async () => (await agents()).find((a) => a.kind === 'codex' && a.model === OSS), 20000)
  ok(one && await until(() => kit.asked().some((x) => /say one/.test(x.said)), 25000), 'Start Anyway starts it', one?.model)
  await kit.rested(one.paneId)
  await shown(p, 'say one')
  await kit.close(one.paneId)
  await until(async () => !(await agents()).length, 10000)
  await until(async () => !(await p.locator('.console').count()), 10000)
  // (Let go, so what's free is what it was.)
  await kit.api('/footprint/let-go', { kind: 'llm' }).catch(() => {})

  // ---------- Home ----------
  await p.locator('[data-tour="new-agent"]:visible').first().click({ timeout: 20000 })
  const box = p.locator('.home-box').first()
  await box.locator('textarea').waitFor({ timeout: 15000 })
  await openPicker(p, box.locator('.home-chip-model'))
  await choose(p, /Claude Code/, OSS)
  await box.locator('textarea').fill('say two')
  await box.locator('textarea').press('Enter')
  const home = ask(p, '.home-center')
  await home.waitFor({ timeout: 8000 })
  ok(TAKES.test(await home.locator('p').innerText()) && /Gemma 4 E4B, which you have too, fits/.test(await home.innerText()) && (await buttons(home)).join() === 'Start with Gemma 4 E4B,Start Anyway,Not Now' && !(await agents()).length, 'Home asks the same, with a smaller one that fits', await home.innerText())
  await shot(p, `${which}-localmemory-home`)
  await home.getByRole('button', { name: 'Start with Gemma 4 E4B' }).click()
  const two = await until(async () => (await agents()).find((a) => a.kind === 'claude'), 20000)
  ok(two?.model === E4B && await until(() => kit.asked().some((x) => /say two/.test(x.said)), 25000) && (await agents()).length === 1, 'and starts it on that one instead', two?.model)
  await kit.rested(two.paneId)
  await shown(p, 'say two')
  await p.locator('[data-tour="new-agent"]:visible').first().click()
  await box.locator('textarea').waitFor({ timeout: 15000 })
  ok(/GPT-OSS 20B/.test(await box.locator('.home-chip-model').innerText()), 'for that once: your own pick is as you left it', await box.locator('.home-chip-model').innerText())
  await openPicker(p, box.locator('.home-chip-model'))
  await choose(p, /Claude Code/, E4B)
  await box.locator('textarea').fill('say three')
  let asked = 0
  const watch = setInterval(() => home.count().then((n) => { asked += n }).catch(() => {}), 100)
  await box.locator('textarea').press('Enter')
  const three = await until(async () => { const l = await agents(); return l.length === 2 ? l.find((a) => a.paneId !== two.paneId) : null }, 20000)
  clearInterval(watch)
  ok(three?.model === E4B && !asked, 'with enough free: it starts, and nothing is asked', [three?.model, asked])
  await kit.rested(three.paneId)
  await shown(p, 'say three')

  // ---------- Hand Off ----------
  await openAgent(p, two.paneId)
  const chip = p.locator('.model-chip').first()
  await chip.waitFor({ timeout: 15000 })
  const toCodex = async (at) => {
    await openPicker(at, at.locator('.model-chip').first())
    await choose(at, /Hand off to Codex/, OSS)
    await at.locator('.ho-pop').waitFor({ timeout: 10000 })
    await until(async () => at.locator('.ho-foot .primary').isEnabled(), 10000)
  }
  await toCodex(p)
  await p.locator('.ho-foot .primary').click()
  const ho = ask(p, '.ho-foot')
  await ho.waitFor({ timeout: 8000 })
  ok(TAKES.test(await ho.locator('p').innerText()) && (await buttons(ho)).join() === 'Start Anyway,Not Now' && (await agents()).length === 2, 'Hand Off asks the same before it moves anything', await ho.innerText())
  await sleep(300)
  await shot(p, `${which}-localmemory-handoff`)
  await ho.getByRole('button', { name: 'Not Now' }).click()
  ok(await until(async () => p.locator('.ho-foot .primary').isVisible(), 4000) && (await agents()).length === 2, 'Not Now: still where it was')
  await p.locator('.ho-foot .primary').click()
  await ho.getByRole('button', { name: 'Start Anyway' }).click({ timeout: 8000 })
  const four = await until(async () => (await agents()).find((a) => a.kind === 'codex' && a.model === OSS), 25000)
  ok(four, 'Start Anyway hands it off')
  await kit.rested(four.paneId)
  ok(!errors.length, 'no page errors', errors)
  await ctx.close()

  // ---------- The phone ----------
  await kit.close(four.paneId)
  await kit.api('/footprint/let-go', { kind: 'llm' }).catch(() => {})
  const { p: ph, ctx: c2, errors: e2 } = await page(b, kit.url, { phone: true, mode: 'dark' })
  const clean = async (scope) => { const f = [await phoneFaults(ph, scope), await spills(ph, scope)]; return { ok: !Object.keys(f[0]).length && !f[1].length, f } }
  await openAgent(ph, 'view:models')
  const ossThere = ph.locator('.om-row').filter({ hasText: 'GPT-OSS 20B' }).first()
  await ossThere.locator('.om-open').tap({ timeout: 20000 })
  await ossThere.locator('[data-om-agent]').tap()
  await ph.locator('.new-agent [data-local-note]').waitFor({ timeout: 10000 })
  await openPicker(ph, ph.locator('.new-agent .mpk-btn'))
  await choose(ph, /Claude Code/, OSS)
  await ph.locator('.new-agent textarea').first().fill('say five')
  await ph.locator('.na-dir input').fill(shop).catch(() => {})
  await ph.locator('.new-agent button[type=submit]').tap()
  const pa = ask(ph, '.new-agent')
  await pa.waitFor({ timeout: 8000 })
  await sleep(400)
  await shot(ph, `${which}-localmemory-phone-new`)
  const seen = await pa.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth })
  const f1 = await clean('.new-agent .om-ask')
  ok(seen && f1.ok && (await buttons(pa)).join() === 'Start with Gemma 4 E4B,Start Anyway,Not Now', 'the phone: New Agent asks the same, whole on the screen, nothing too small to tap', [seen, f1.f])
  const n = (await agents()).length
  await pa.getByRole('button', { name: 'Start with Gemma 4 E4B' }).tap()
  const five = await until(async () => { const l = await agents(); return l.length === n + 1 ? l.find((a) => ![two.paneId, three.paneId].includes(a.paneId)) : null }, 20000)
  ok(five?.model === E4B, 'and starts it on the computer', five?.model)
  await kit.rested(five.paneId)
  await openAgent(ph, five.paneId)
  await ph.locator('.model-chip').first().waitFor({ timeout: 15000 })
  await toCodex(ph)
  await ph.locator('.ho-foot .primary').tap()
  await ask(ph, '.ho-foot').waitFor({ timeout: 8000 })
  await sleep(400)
  await shot(ph, `${which}-localmemory-phone-handoff`)
  const f2 = await clean('.ho-foot')
  ok(f2.ok, 'and Hand Off there too', f2.f)
  await ask(ph, '.ho-foot').getByRole('button', { name: 'Not Now' }).tap()
  ok(!withoutCutOff(e2).length, 'no page errors on the phone', e2)
  await c2.close()
} catch (e) {
  ok(false, 'the suite ran to its end', `${e.stack?.slice(0, 900)}\n${kit.log().slice(-1200)}`)
} finally {
  await b.close()
  kit.stop()
}
const st = done()
process.exit(st.fail ? 1 : 0)
