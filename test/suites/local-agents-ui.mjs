// Agents on a model on this computer, as they look, in the browser named by BRIDGE_TEST_BROWSER, on
// a computer and a phone, with the same stand-ins as local-agents.mjs. Nobody is signed in to
// anything here.
//   Open Models: a model that's good enough for an agent offers to start one, beside Chat; one that
//     isn't doesn't; and New Agent opens with it picked.
//   The picker: "On this computer" under each agent that can run on one, with no sign-in asked for.
//   Once, in few words, before it starts: that it runs here, free, slower, and likelier to be wrong;
//     and what it would wait for. (With too little memory it asks: local-agents-memory.mjs.)
//   The running agent: what it runs on; loading, reading (how far, how long) and writing; what to do
//     when the conversation is longer than the model reads.
//   Hand Off to one, from its summary, with how much it reads; and the phone, for the same computer.
import fs from 'node:fs'
import path from 'node:path'
import { checks, until, sleep, browser, page, shot, phoneFaults, spills, withoutCutOff } from '../lib/harness.mjs'
import { openPicker, pickerRows, pickerLevels, pickerSides, pickerSide } from '../lib/picker.mjs'
import { localKit, E4B, OSS } from '../lib/localagents.mjs'

const { ok, skip, done } = checks('local-agents-ui')
if (process.platform === 'win32') { skip('agents on a model on this computer', 'their stand-ins are shell scripts'); done(); process.exit(0) }
const LONG = 'reads and writes everything in this folder and says what it found, then does it again '.repeat(2).trim()
const kit = await localKit('local-agents-ui', { marks: { 'gemma-4-e4b': ['claude', 'codex', 'opencode'], 'gpt-oss-20b': ['codex', 'claude'], 'gemma-4-e2b': [] }, env: { BRIDGE_LLM_IDLE_MS: '20000', BRIDGE_LLAMA_LOAD_MS: '8000' } })
const { b, which } = await browser()
const openAgent = (p, id) => p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), id)
const SAID = /free, but slower, and it makes more mistakes than the big hosted models, so check its work/
try {
  const shop = kit.project('shop')
  fs.writeFileSync(path.join(kit.home, '.claude.json'), JSON.stringify({ projects: { [shop]: { hasTrustDialogAccepted: true } } }))
  await kit.api('/projects', { path: shop }).catch(() => {})
  const { p, ctx, errors } = await page(b, kit.url, {})

  // ---------- Open Models ----------
  await openAgent(p, 'view:models')
  const row = (id) => p.locator('.om-row').filter({ hasText: id })
  await row('Gemma 4 E4B').first().waitFor({ timeout: 20000 })
  // (A row's Start an Agent is under it, once it's opened.)
  const openRow = async (at) => { const b = at.locator('.om-open'); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); return at }
  const starts = []
  for (const name of ['Gemma 4 E2B', 'Gemma 4 E4B', 'GPT-OSS 20B']) starts.push(...(await (await openRow(row(name).first())).locator('[data-om-agent]').allInnerTexts()).map((w) => [name, w.trim()]))
  ok(starts.length === 2 && starts.every(([, w]) => w === 'Start an Agent') && !starts.some(([n]) => /E2B/.test(n)), 'Open Models: a model good enough for an agent offers to start one; one that isn\'t doesn\'t', starts)
  await shot(p, `${which}-localagents-models`)
  await p.locator('[data-om-agent]').first().click()
  const na = p.locator('.new-agent')
  await na.waitFor({ timeout: 10000 })
  const note = p.locator('.new-agent [data-local-note]')
  await note.waitFor({ timeout: 10000 })
  ok((await p.locator('[data-local-note]').count()) === 1 && SAID.test(await note.innerText()) && /Codex\s*GPT-OSS 20B/.test(await na.locator('.mpk-btn').innerText()), 'New Agent opens with it picked, in the agent it does best with, and says once what to expect and to check its work', [await note.innerText(), await na.locator('.mpk-btn').innerText()])

  // ---------- The picker ----------
  await openPicker(p, na.locator('.mpk-btn'))
  await pickerSide(p, /Claude Code/)
  const here = async () => (await pickerRows(p)).filter((r) => /^bridge:/.test(r.id))
  const cl = await until(async () => { const r = await here(); return r.length ? r : null }, 8000)
  ok(cl?.length === 2 && cl.every((r) => !r.off) && /On this computer/.test(await p.locator('.mpk-main').innerText()), 'Claude Code\'s list has the models on this computer, ready with nobody signed in', cl)
  await pickerSide(p, /OpenCode/)
  const oc = await until(async () => { const r = await here(); return r.length ? r : null }, 8000)
  ok(oc?.length === 1 && oc[0].id === E4B, 'and each agent only the ones that are good enough for it', oc)
  await shot(p, `${which}-localagents-picker`)
  await pickerSide(p, /Codex/)
  await p.locator(`.mpk-item[data-model="${OSS}"]`).first().click()
  await until(async () => !(await p.locator('.mpk').count()), 4000, 50)
  ok(/GPT-OSS 20B/.test(await na.locator('.mpk-btn').innerText()) && !/sign in/i.test(await na.innerText()), 'picked, there\'s nothing to sign in to', await na.innerText())
  await openPicker(p, na.locator('.mpk-btn'))
  await pickerSide(p, /Claude Code/)
  await p.locator(`.mpk-item[data-model="${E4B}"]`).first().click()
  await until(async () => !(await p.locator('.mpk').count()), 4000, 50)
  await na.locator('textarea').first().fill('read for 6 s and then write for 4 s')
  await na.locator('.na-dir input').fill(shop)
  await na.locator('textarea').first().focus()
  await sleep(500)
  await shot(p, `${which}-localagents-new`)
  await na.locator('button[type=submit]').click()

  // ---------- Home, in another window ----------
  {
    const { p: h, ctx: ch, errors: eh } = await page(b, kit.url, {})
    await h.locator('[data-tour="new-agent"]:visible').first().click({ timeout: 20000 })
    const box = h.locator('.home-box').first()
    await box.locator('textarea').waitFor({ timeout: 15000 })
    const foot = () => h.locator('.mpk-foot').innerText()
    await openPicker(h, box.locator('.home-chip-model'))
    await pickerSide(h, 'local')
    await h.locator(`.mpk-item[data-model="${OSS}"]`).first().click({ timeout: 8000 })
    await openPicker(h, box.locator('.home-chip-model'))
    const runs = await until(async () => { const l = await pickerLevels(h, 'Run with'); return l.length ? l : null }, 8000)
    ok(runs?.join(' ') === 'chat+ codex claude' && /What you ask stays here/.test(await foot()), 'Home, a model on this computer: Bridge AI, or an agent it\'s good enough for', [runs, await foot()])
    await h.locator('.mpk .mc-levels[aria-label="Run with"] [data-level="claude"]').click()
    ok(await until(async () => /Commands Claude Code runs can use the internet/.test(await foot()), 5000), 'in an agent: that its commands can use the internet', await foot())
    await h.keyboard.press('Escape')
    const under = await until(async () => { const t = await h.locator('body').innerText(); return SAID.test(t) ? t : null }, 8000)
    ok(under && !/Sign in first|isn.t signed in/.test(under), 'and nobody\'s asked to sign in for it', under || await h.locator('body').innerText())
    await shot(h, `${which}-localagents-home`)
    ok(!eh.length, 'no page errors in Home', eh)
    await ch.close()
  }

  // ---------- The running agent ----------
  const a = await until(async () => (await kit.api('/fleet')).agents[0], 20000)
  await p.locator('.console').first().waitFor({ timeout: 15000 })
  const doing = []
  const live = p.locator('.live-text').first()
  await until(async () => { const t = (await live.count()) ? (await live.innerText({ timeout: 1000 }).catch(() => '')).trim() : ''; if (t && doing.at(-1) !== t) { doing.push(t); if (/reading, \d+%/.test(t) && doing.filter((d) => /reading/.test(d)).length === 1) await shot(p, `${which}-localagents-reading`) } return doing.some((d) => /reading, \d+%/.test(d)) && (await kit.agent(a.paneId))?.status !== 'working' }, 40000, 200)
  ok(doing.some((d) => /Loading Gemma 4 E4B/.test(d)) && doing.some((d) => /^Gemma 4 E4B is reading, \d+%/.test(d)), 'the agent says it\'s loading the model, then reading and how far it is', doing)
  const chip = p.locator('.model-chip').first()
  ok(/Gemma 4 E4B/.test(await chip.innerText()) && /On this computer/.test(await chip.innerText()) && await chip.locator('.mc-here').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'its chip names the model and "On this computer", in full', await chip.innerText())
  ok((await p.locator('.here-tag[aria-label="On this computer"]').count()) >= 1 && !(await p.locator('.acct-tag').count()), 'and in the sidebar it\'s marked so, with no account')
  const all = await p.locator('body').innerText()
  ok(!/\$0\.4|0\.43|bridge:gemma|claude-local/.test(all) && !SAID.test(await p.locator('.console').first().innerText()), 'no price, no id, and nothing said twice')
  ok(await until(async () => /Done here/.test(await p.locator('.console').first().innerText()), 10000), 'and its answer is in the chat')
  await kit.send(a.paneId, 'out of memory now')
  ok(await until(async () => /ran out of memory\. Close apps you don't need and ask again, or choose a smaller model/.test(await p.locator('.console').first().innerText()), 10000), 'out of memory: said in the chat, with what to do')

  // ---------- Hand Off ----------
  await openPicker(p, chip)
  await until(async () => (await pickerSides(p)).some((s) => /Hand off to Codex/.test(s.name)), 10000)
  const sides = await pickerSides(p)
  const first = await until(async () => { const r = await here(); return r.some((x) => x.id === OSS) ? r : null }, 8000)
  ok(first && sides.some((s) => /Hand off to Codex/.test(s.name)), 'its picker: the other models on this computer, and Hand off to', sides.map((s) => s.name))
  await pickerSide(p, /Hand off to Codex/)
  await until(async () => (await here()).length, 8000)
  await p.locator(`.mpk-item[data-model="${OSS}"]`).first().click()
  const ho = p.locator('.ho-pop')
  await ho.waitFor({ timeout: 10000 })
  const words = await until(async () => { const t = await ho.innerText(); return /starts from the summary/.test(t) ? t : null }, 10000)
  ok(/Codex on this computer/.test(words || '') && SAID.test(words) && /reads about \d+ pages at a time/.test(words) && !/ACCOUNT/i.test(words), 'handing off to one: it starts from the summary, how much it reads, and no account', words || await ho.innerText())
  await sleep(400)
  await shot(p, `${which}-localagents-handoff`)
  await ho.locator('.ho-foot .primary').click()
  const cx = await until(async () => (await kit.api('/fleet')).agents.find((x) => x.kind === 'codex' && x.accountId === 'codex-local'), 25000)
  ok(cx?.model === OSS && await until(() => kit.asked().some((x) => x.agent === 'responses' && /handover|Handed|taking over/i.test(x.said)), 25000), 'and it goes on there', cx?.model)
  await kit.rested(cx.paneId)

  // ---------- More to read than it takes ----------
  await openAgent(p, cx.paneId)
  await kit.send(cx.paneId, `long ${'word '.repeat(56000)}`).catch(() => {})
  const trouble = p.locator('[data-local-trouble="long"]')
  ok(await until(async () => trouble.count(), 20000) && /longer than GPT-OSS 20B reads at a time, about \d+ pages\. Sum it up to go on, or hand it off/.test(await trouble.innerText()), 'a conversation longer than it reads: said, with a way on', await p.locator('.console').first().innerText().then((t) => t.slice(-400)))
  await shot(p, `${which}-localagents-long`)
  await trouble.locator('button').click().catch(() => {})
  ok(await until(() => fs.existsSync(path.join(kit.home, 'codex-compacted')), 10000), 'Sum It Up does it')
  ok(!errors.length, 'no page errors', errors)

  // ---------- What Codex does without asking, as Home says it (its sandbox runs commands in either) ----------
  {
    const { p: h, ctx: ch } = await page(b, kit.url, {})
    await h.locator('[data-tour="new-agent"]:visible').first().click({ timeout: 20000 })
    const box = h.locator('.home-box').first()
    await box.locator('textarea').waitFor({ timeout: 15000 })
    await openPicker(h, box.locator('.home-chip-model'))
    await pickerSide(h, /Codex/)
    await h.locator(`.mpk-item[data-model="${OSS}"]`).first().click({ timeout: 8000 })
    await box.locator('.home-chip[aria-haspopup="menu"]').filter({ hasText: /Ask first|Edit freely/ }).first().click()
    const may = await until(async () => { const l = await h.locator('[role=menuitemradio] small').allInnerTexts(); return l.length === 3 ? l : null }, 5000)
    ok(/runs commands in its sandbox without asking, unless your Codex settings are stricter/.test(may?.[0] || '') && /runs commands in its sandbox without asking\. Asks before anything else/.test(may?.[1] || ''), 'what it may do says what Codex does without asking', may)
    await sleep(400)
    ok(await h.locator('[role=menuitemradio]').last().evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + 20, r.bottom - 6)) }), 'with all three choices in sight')
    await shot(h, `${which}-localagents-access`)
    await ch.close()
  }

  // ---------- No way to the model any more (server: localagents.js cutOff) ----------
  {
    await kit.rested(cx.paneId)
    const { p: q, ctx: cq } = await page(b, kit.url, {})
    // (What local-agents-security.mjs sees the server say of one, in a window told so of this one.)
    // (In the page, not by route: its service worker asks for it, which WebKit's route doesn't see.)
    await q.addInitScript((pane) => {
      const [Real, ask] = [window.EventSource, window.fetch]
      window.EventSource = function (url, o) { return /\/api\/events/.test(url) ? { readyState: 0, addEventListener() {}, close() {} } : new Real(url, o) }
      Object.assign(window.EventSource, { CONNECTING: 0, OPEN: 1, CLOSED: 2 })
      window.asked = []
      window.fetch = async (url, o) => {
        const u = String(url?.url || url)
        if (/\/restart$/.test(u)) { window.asked.push(decodeURIComponent(u)); return Response.json({ ok: true, paneId: pane }) }
        const r = await ask(url, o)
        if (!/\/api\/fleet$/.test(u)) return r
        const f = await r.json()
        for (const y of f.agents) if (y.paneId === pane) { y.status = 'idle'; y.local = { ...y.local, problem: { code: 'restart' } } }
        return Response.json(f)
      }
    }, cx.paneId)
    await q.reload()
    await openAgent(q, cx.paneId)
    const cut = q.locator('[data-local-trouble="restart"]')
    ok(await until(async () => cut.count(), 15000) && /has to be started again to go on/.test(await cut.innerText()) && !(await q.locator('button').filter({ hasText: /^Sign in$/i }).count()), 'one with no way to the model: it says to start it again, and offers no sign-in', await cut.innerText().catch(() => null))
    await sleep(600)
    await shot(q, `${which}-localagents-restart`)
    await cut.locator('button').click()
    const asked = await until(async () => { const l = await q.evaluate(() => window.asked); return l.length ? l : null }, 5000)
    ok(asked?.[0].includes(`/agents/${cx.paneId}/restart`), 'and Restart asks for it', asked)
    await cq.close()
    // Bridge AI to be started again while one works: said that it's interrupted.
    const { p: r, ctx: cr } = await page(b, kit.url, {})
    await r.addInitScript((pane) => {
      const [Real, ask] = [window.EventSource, window.fetch]
      window.EventSource = function (url, o) { return /\/api\/events/.test(url) ? { readyState: 0, addEventListener() {}, close() {} } : new Real(url, o) }
      Object.assign(window.EventSource, { CONNECTING: 0, OPEN: 1, CLOSED: 2 })
      window.fetch = async (url, o) => {
        const u = String(url?.url || url)
        const x = await ask(url, o)
        if (!/\/api\/(fleet|fix|config)$/.test(u)) return x
        const f = await x.json()
        if (/fix$/.test(u)) f.restart = [{ label: 'Full Disk Access' }]
        else if (/config$/.test(u)) f.runtime = { ...f.runtime, keep: true } // (Keep Agents Running, off in a kit)
        else for (const y of f.agents) if (y.paneId === pane) y.status = 'working'
        return Response.json(f)
      }
    }, cx.paneId)
    await r.reload()
    await r.locator('.update-chip').filter({ hasText: 'Restart to apply' }).first().click({ timeout: 15000 })
    const says = await until(async () => { const t = await r.locator('.update-pop').innerText(); return /interrupted/.test(t) ? t : null }, 5000)
    ok(/Your agents keep running meanwhile\. Those on a model on this computer are interrupted, and go on in their conversations after\./.test(says || ''), 'before Bridge AI restarts: it says these are interrupted', says)
    await sleep(400)
    await shot(r, `${which}-localagents-restarting`)
    await cr.close()
  }

  // ---------- Another model, while one works ----------
  await kit.api(`/agents/${encodeURIComponent(cx.paneId)}/prompt`, { text: 'write for 14 s' })
  await until(async () => (await kit.agent(cx.paneId))?.local?.phase === 'writing', 15000, 100)
  await openAgent(p, 'view:models')
  await (await openRow(row('Gemma 4 E4B').first())).locator('[data-om-agent]').click()
  ok(await until(async () => /One model runs at a time, so this one starts when that turn ends/.test(await note.innerText()), 8000), 'another model while one works: said before it starts', await note.innerText().catch(() => null))
  await shot(p, `${which}-localagents-waits`)
  await p.keyboard.press('Escape')
  await ctx.close()

  // ---------- Dark, and the phone ----------
  const { p: d, ctx: c2 } = await page(b, kit.url, { mode: 'dark' })
  await openAgent(d, cx.paneId)
  await d.locator('.model-chip').first().waitFor({ timeout: 15000 })
  await shot(d, `${which}-localagents-dark`)
  await c2.close()
  await kit.rested(cx.paneId)
  const { p: ph, ctx: c3, errors: e3 } = await page(b, kit.url, { phone: true, mode: 'dark' })
  await openAgent(ph, 'view:models')
  const mine = ph.locator('.om-row').filter({ hasText: 'GPT-OSS 20B' }).first()
  await mine.waitFor({ timeout: 20000 })
  await openRow(mine)
  await mine.locator('[data-om-agent]').waitFor({ timeout: 10000 })
  await sleep(600)
  await shot(ph, `${which}-localagents-phone-models`)
  const clean = async (scope) => { const f = [await phoneFaults(ph, scope), await spills(ph, scope)]; return { ok: !Object.keys(f[0]).length && !f[1].length, f } }
  const om = await clean('.om')
  ok(om.ok, 'the phone: Open Models, with nothing too small to tap or off the screen', om.f)
  await ph.locator('[data-om-agent]').first().tap()
  await ph.locator('.new-agent [data-local-note]').waitFor({ timeout: 10000 })
  await ph.locator('.new-agent textarea').first().fill(`read for 5 s, ${LONG}`)
  await ph.locator('.na-dir input').fill(shop).catch(() => {})
  await sleep(700)
  await shot(ph, `${which}-localagents-phone-new`)
  const nw = await spills(ph, '.new-agent')
  ok(/Codex\s*GPT-OSS 20B/.test(await ph.locator('.new-agent .mpk-btn').innerText()), 'and which agent runs it, as the same model runs under several', await ph.locator('.new-agent .mpk-btn').innerText())
  ok(SAID.test(await ph.locator('.new-agent [data-local-note]').innerText()) && !nw.length, 'New Agent there says the same, with nothing past its box', nw)
  const n = kit.asked().length
  await ph.locator('.new-agent button[type=submit]').tap()
  ok(await until(() => kit.asked().length > n, 25000), 'and starts it on the computer')
  ok(await until(async () => /is reading/.test(await ph.locator('body').innerText()), 15000, 150), 'where the phone shows what it\'s doing')
  await shot(ph, `${which}-localagents-phone-reading`)
  await until(async () => /Done here/.test(await ph.locator('body').innerText()), 20000)
  const mc = await ph.locator('.model-chip').first().evaluate((e) => { const r = e.getBoundingClientRect(); return { on: r.right <= innerWidth && r.height >= 32, cut: [...e.querySelectorAll('*')].some((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflow !== 'visible'), text: e.innerText } })
  ok(mc.on && !mc.cut && /Gemma 4 E4B|GPT-OSS 20B/.test(mc.text), 'and the agent there names its model in full', mc)
  await shot(ph, `${which}-localagents-phone-agent`)
  ok(!withoutCutOff(e3).length, 'no page errors on the phone', e3)
  await c3.close()
} catch (e) {
  ok(false, 'the suite ran to its end', `${e.stack?.slice(0, 900)}\n${kit.log().slice(-1200)}`)
} finally {
  await b.close()
  kit.stop()
}
const st = done()
process.exit(st.fail ? 1 : 0)
