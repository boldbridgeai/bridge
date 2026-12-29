// Insights › Overview as a person has its report written and uses it (src/components/insights/Write.jsx,
// Report.jsx, report.js), in the browser named by BRIDGE_TEST_BROWSER, on a computer and on a phone's
// screen. Who writes it is stood in for (lib/reportmodel.mjs); how it's made and checked is
// suites/insights-report.mjs's, and the buttons on what the rules find are insights-do.mjs's.
//   Before: the same sections from the rules alone, the offer on a row of its own with what it adds, who
//     writes it and about how many tokens; what goes to whom, before anything does.
//   While: how far it is, Stop, the page closed and opened again. When it can't: why, and the last one.
//   After: every part, each point made in full once, quotes that open their conversation, each button to
//     where it ends, and the week's question once.
//   A linked computer with an older Bridge AI, which has no report: it says that, with its numbers.
//   With a project, a file and people of long names, on every tab: nothing cut short or off the page.
//   BRIDGE_TEST_PICTURES=1: the whole of each tab, as pictures (test/.out/shots), in more themes.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, phoneFaults, tapPlace, noServiceWorker, changeAnswer, spills, testClock, asPerson, withoutCutOff, TEST } from '../lib/harness.mjs'
import * as people from '../lib/histories.mjs'
import { reportModel } from '../lib/reportmodel.mjs'

const { ok, done } = checks('insights-write')
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-16 15:40')
people.from(+clock.at)
const PICTURES = process.env.BRIDGE_TEST_PICTURES === '1'
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const before = async (ctx) => { await clock.install(ctx); await noServiceWorker(ctx) }
const SECTIONS = ['areas', 'well', 'wrong', 'rules', 'tries', 'prompts', 'meets']

const kitFor = async (name, who, env = {}) => {
  let kept
  const kit = await startKit(`insights-write-${name}`, { window: true, config: { meetings: { insights: true } }, env: ({ home, data }) => { kept = { home, data }; people[who](kept); return { ...clock.env, ...env } } })
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  const me = asPerson(kit, { testHeader: true })
  await kit.api('/setup', { name: 'Tester' })
  people[`${who}Meetings`]?.({ data: kit.data })
  await people[`${who}Rule`]?.(me, kept)
  await until(async () => (await me('/insights/you')).updating === false, 90000)
  await until(async () => { const f = await me('/insights/findings'); return f.list && !f.updating }, 90000)
  return { kit, me, kept }
}
const open = async (kit, { phone = false, mode = 'light', theme = 'bridge', change } = {}) => {
  const w = await page(b, kit.url, { window: kit.windowSecret, phone, mode, theme, before: async (c) => { await before(c); await change?.(c) } })
  const { p } = w
  const settled = () => until(async () => !(await p.locator('.ip :is(.skeleton-rows, [data-looking])').count()) && await p.locator('.ip-body[data-tab]').count() > 0, 60000)
  const go = async (tab = 'overview') => {
    await until(async () => {
      if (phone) await tapPlace(p, 'insights')
      else await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } })))
      await p.locator(`.ip [data-view="${tab}"]`).click({ timeout: 8000 })
      await settled()
      await p.waitForTimeout(700)
      return p.locator(`.ip-body[data-tab="${tab}"]`).isVisible()
    }, 60000)
  }
  const press = async (l) => { await l.scrollIntoViewIfNeeded(); await (phone ? l.tap({ timeout: 10000 }) : l.click({ timeout: 10000 })) }
  const part = (s) => p.locator(`.rp [data-section="${s}"]`)
  const offer = p.locator('.rp-write')
  const dlg = p.locator('.mt-dialog')
  const says = (l) => l.innerText({ timeout: 8000 }).then((x) => x.replace(/\s+/g, ' ').trim(), () => '')
  const whole = async (name) => {
    const was = p.viewportSize()
    await p.waitForTimeout(350)
    const tall = await p.locator('.ip-body').first().evaluate((e) => e.scrollHeight)
    await p.setViewportSize({ width: was.width, height: Math.min(9000, tall + 170) }); await p.waitForTimeout(450)
    await shot(p, `${tag}report-${name}`)
    await p.setViewportSize(was)
  }
  return { ...w, go, press, part, offer, dlg, says, whole }
}
const visible = (l) => l.waitFor({ timeout: 15000 }).then(() => true, () => false)

const model = await reportModel({ write: people.heavyWrites })
const { kit, me, kept } = await kitFor('heavy', 'heavy', model.env)
const work = path.join(kept.home, 'code', 'harbor')
const ended = () => until(async () => { const s = await me('/insights/story'); return s.job ? null : s }, 60000, 200)

// The page says each thing once: what's under Where Things Go Wrong isn't argued again further down.
const once = async (w, name) => {
  const says = await w.p.evaluate(() => {
    const text = (e) => e?.innerText.replace(/\s+/g, ' ').trim() || ''
    const glance = Object.fromEntries([...document.querySelectorAll('.rp-glance [data-part]')].map((e) => [e.dataset.part, text(e.querySelector('p'))]))
    return {
      glance, wrong: [...document.querySelectorAll('.rp [data-wrong]')].map((e) => ({ id: e.dataset.wrong, title: text(e.querySelector('h3')), then: !!e.querySelector('.rp-then') })),
      helps: [...document.querySelectorAll('.rp :is([data-rule], [data-try], [data-prompt])')].map((e) => ({ id: e.dataset.rule || e.dataset.try || e.dataset.prompt, text: text(e).replace(text(e.querySelector('blockquote')), ''), see: /See Why/.test(text(e)) })),
    }
  })
  const file = Object.values(says.glance).filter((x) => x.includes('server/index.js'))
  ok(file.length <= 1, `${name}: at a glance, server/index.js is in one of the four at most`, says.glance)
  ok(says.wrong.filter((x) => x.id === 'clash').length === 1 && !says.helps.some((x) => /17 of the 23|merge conflicts/.test(x.text)), `${name}: its point is made in full once, and not argued again where the prompt is`, says.helps.filter((x) => x.id === 'clash'))
  const wrong = new Set(says.wrong.map((x) => x.id).filter(Boolean))
  ok(says.helps.filter((x) => wrong.has(x.id) && x.see !== undefined).every((x) => x.see), `${name}: what helps with a point leads back to it`, says.helps.map((x) => [x.id, x.see]))
  ok(says.wrong.every((x) => x.then || !x.id), `${name}: and each counted point to what helps`, says.wrong)
  return says
}

// ---------- Before one ----------
{
  const w = await open(kit)
  await w.go()
  const { p } = w
  ok(await p.locator('.rp[data-by="rules"]').count() === 1 && await visible(w.offer), 'with none written: the sections from the rules alone, and the offer on a row of its own')
  const says = await w.says(w.offer)
  ok(/What got done, where agents went wrong in your own words, and rules and prompts made from it\./.test(says) && /Opus 4\.5 writes it and Haiku 4\.5 takes the notes: about [\d.]+K tokens\./.test(says), 'it says what it adds, who writes it, and about how many tokens', says)
  ok(await w.offer.locator('button.btn.primary').count() === 1 && /^Write the Full Report…$/.test(await w.says(w.offer.locator('button.btn.primary'))), 'on a button, not a link in a sentence')
  const all = await w.says(p.locator('.rp'))
  ok(!/without a model/i.test(all) && /counted on this computer/.test(all), 'and the page says what it goes by, never "without a model"', /From [^.]*\./.exec(all)?.[0])
  await once(w, 'from the rules alone')
  if (PICTURES) await w.whole('rules')
  // Your Year: all of it, across the page.
  const year = await p.locator('[data-section="year"] .us-heat').first().evaluate((e) => { const body = document.querySelector('.ip .rp').getBoundingClientRect(); const r = e.closest('[data-section]').getBoundingClientRect(); const cells = e.closest('[data-section]').querySelectorAll('rect[data-day]'); return { page: Math.round(body.width), wide: Math.round(r.width), cells: cells.length } })
  ok(year.wide >= year.page - 4 && year.cells > 360, 'Your Year is the whole year, as wide as the page', year)
  ok(model.sent.length === 0, 'and nothing was sent to any model for all that', model.sent.length)

  // What goes, to whom.
  await w.press(w.offer.locator('button.btn.primary'))
  await visible(w.dlg.locator('[data-goes]'))
  const goes = await w.says(w.dlg)
  ok(/Haiku 4\.5 is given a little of each conversation: what you asked and how the agent answered, cut short\. Opus 4\.5 writes the report from its notes, with some of your own words, what was counted here, and the names of your projects and files with the rules they have\. Your meetings' names and action items go to it too\./.test(goes) && /Keys and passwords Bridge AI recognizes are taken out first, and nothing goes to anyone else\./.test(goes) && /About [\d.]+K tokens for \d+ conversations\. The next one reads only what's new\./.test(goes), 'before it goes: what, to whom, and for how much', goes)
  await p.waitForTimeout(300); await shot(p, `${tag}write-ask`)
  // Another model: what it says is of that one.
  await w.press(w.dlg.locator('.ms-btn'))
  const row = p.locator('[role="option"], .mp-row, .ms-row').filter({ hasText: 'Haiku 4.5' }).first()
  if (await visible(row)) {
    await w.press(row)
    ok(!!(await until(async () => /^.*Haiku 4\.5 is given a little of each conversation: .* It writes the report from that/.test(await w.says(w.dlg.locator('[data-goes]'))), 10000)), 'with another model picked, it says that one', await w.says(w.dlg.locator('[data-goes]')))
  } else ok(false, 'another model can be picked')
  await p.keyboard.press('Escape'); await p.waitForTimeout(200)
  if (await w.dlg.count()) await w.press(w.dlg.locator('button', { hasText: /^Cancel$/ }))
  ok(!(await w.dlg.count()) && model.sent.length === 0, 'Cancel sends nothing')

  // ---------- While it's written ----------
  model.wait = 400
  await w.press(w.offer.locator('button.btn.primary'))
  await visible(w.dlg.locator('[data-goes]'))
  await w.press(w.dlg.locator('[data-write="go"]'))
  ok(await visible(w.offer.locator('[data-stop]')) && !!(await until(async () => /Reading your conversations: \d+ of 1\d\d/.test(await w.says(w.offer)), 15000, 100)), 'while it reads, how many of how many', await w.says(w.offer))
  await shot(p, `${tag}write-reading`)
  // Closed, and opened again.
  await p.reload(); await w.go()
  ok(await visible(w.offer.locator('[data-stop]')) && /Opus 4\.5 is on it/.test(await w.says(w.offer)), 'the page closed and opened again: it\'s still being written', await w.says(w.offer))
  await w.press(w.offer.locator('[data-stop]'))
  ok(!!(await until(async () => await w.offer.locator('[data-write="first"]').count() === 1, 15000)), 'Stop: it stops, and the offer is back', await w.says(w.offer))
  const read = model.sent.filter((x) => x.kind === 'reader').length
  model.wait = 0
  await until(async () => /with \d+ conversations to read/.test(JSON.stringify(await me('/insights/story/plan'))) || (await me('/insights/story/plan')).new < 148, 5000)
  await w.press(w.offer.locator('[data-write="first"]'))
  await visible(w.dlg.locator('[data-goes]'))
  // (All of them by then, where the last answers came just before Stop.)
  ok(/The rest are read already\.|with no conversation to read again\./.test(await w.says(w.dlg.locator('[data-goes]'))), 'and what was read before that isn\'t read again', await w.says(w.dlg.locator('[data-goes]')))
  await w.press(w.dlg.locator('[data-write="go"]'))
  ok(!!(await until(async () => await p.locator('.rp[data-by="model"]').count() === 1 && !(await w.offer.locator('[data-stop]').count()), 30000)), 'it\'s written, and it\'s on the page')
  ok(model.sent.filter((x) => x.kind === 'reader').length < 13 + read + 2, 'having read each once')

  // ---------- The report ----------
  const order = await p.locator('.rp [data-section]').evaluateAll((all) => all.map((e) => e.dataset.section))
  ok(JSON.stringify(order.filter((x) => SECTIONS.includes(x))) === JSON.stringify(SECTIONS) && order[0] === 'glance', 'every part, in order', order)
  ok(await p.locator('.rp-glance [data-part]').count() === 4, 'four at a glance')
  const by = await w.says(p.locator('.rp-by'))
  ok(/^Written today by Opus 4\.5, from \d+ conversations and 2 meetings\./.test(by), 'when, by whom, and from what', by)
  await once(w, 'written')
  const room = p.locator('.rp [data-wrong="room"]')
  ok(/Main .*limit/i.test(await w.says(room.locator('h3'))) && await room.locator('.evi-lanes, svg, [class*="fx-"]').count() > 0, 'a counted point has its own words and its chart', await w.says(room))
  const quote = p.locator('.rp [data-wrong=""] .rp-cite').filter({ hasText: 'I only asked for the last row.' })
  ok(await quote.count() === 1, 'one of its own has what was said, word for word')
  if (PICTURES) await w.whole('written')
  await p.waitForTimeout(200); await shot(p, `${tag}write-report`)

  // Links go to their part.
  await w.press(p.locator('.rp-glance [data-part="hindering"] .rp-then'))
  await p.waitForTimeout(900)
  ok(await w.part('wrong').evaluate((e) => { const r = e.getBoundingClientRect(), b = document.querySelector('.ip-body').getBoundingClientRect(); return r.top >= b.top - 6 && r.top < b.top + b.height / 2 }), 'a line at a glance leads to its part')

  // Asked once: each week.
  const each = p.locator('[data-each]')
  ok(await visible(each) && /Bring it up to date each week\?/.test(await w.says(each)), 'under the first one: each week?')
  ok(await w.says(each.locator('[data-where]')) === 'Through Anthropic.', 'beside it, where they\'re asked', await w.says(each))
  await w.press(each.locator('[data-weekly]'))
  ok(!!(await until(async () => !(await each.count()) && (await me('/insights/story')).weekly === true, 10000)), 'pressed, it\'s set, and not asked again')
  const menu = async () => { await w.press(p.locator('.rp-head [aria-haspopup="menu"]')); return p.locator('.rp-head [role="menuitem"]').allInnerTexts() }
  const items = await menu()
  ok(items.some((x) => /Stop Bringing It Up to Date Each Week/.test(x)) && items.some((x) => /Write It Again/.test(x)), 'and the menu turns it off, or has it written again', items)
  await w.press(p.locator('.rp-head [role="menuitem"]').filter({ hasText: 'Stop Bringing It Up' }))
  ok(!!(await until(async () => (await me('/insights/story')).weekly === false, 10000)) && !(await each.count()), 'turned off there, and still not asked again')

  // A rule of its own: shown with where it goes, changed, saved.
  const own = p.locator('.rp [data-rule="own"]').first()
  await w.press(own.locator('[data-does="rule"]'))
  const form = own.locator('.fd-rule')
  ok(/^Goes in harbor's memory, for every agent you start there in Bridge AI\.$/.test(await w.says(form.locator('label .small'))) && /^Change only what was asked for\./.test(await form.locator('textarea').inputValue()), 'Add…: the rule in full, and where it goes, before anything is saved', await w.says(form))
  const notes = async () => { const { project } = await me('/memory/projects/at', { paths: [work] }); return JSON.stringify(await me(`/memory/projects/${project.id}`)) }
  ok(!(await notes()).includes('Change only what was asked for'), '(nothing saved yet)')
  await form.locator('textarea').fill('Change only what was asked for, and say what else you saw.')
  await w.press(form.locator('.btn.primary'))
  ok(!!(await until(async () => /Saved in harbor's memory\./.test(await w.says(own)), 10000)) && (await notes()).includes('Change only what was asked for, and say what else you saw.'), 'saved as it was left, and the row says where', await w.says(own))
  await p.reload(); await w.go()
  ok(/Saved in harbor's memory\./.test(await w.says(p.locator('.rp [data-rule="own"]').first())), 'and still says so after')
  // One the rules found, saved from the report.
  const told = p.locator('.rp [data-rule="told"]')
  await w.press(told.locator('[data-does="rule"]'))
  await w.press(told.locator('.fd-rule .btn.primary'))
  ok(!!(await until(async () => /Saved/.test(await w.says(told)), 15000)), 'a counted one, saved from it, says so too', await w.says(told))

  // The buttons.
  await w.press(p.locator('.rp [data-try="room"] [data-does="handoff"]'))
  ok(await visible(p.locator('[data-handoff-flow]:visible')), 'Set Up the Handoff opens that setting')
  await p.reload(); await w.go()
  const prompt = p.locator('.rp .rp-prompt').filter({ hasText: 'Measure the first load properly' })
  await w.press(prompt.locator('[data-does="agent"]'))
  const box = p.locator('.start-box textarea:visible').first()
  ok(await visible(box) && /^Measure the first load with nothing cached:/.test(await box.inputValue()) && await p.evaluate(() => [...document.querySelectorAll('input, select, button')].some((e) => (e.value || e.innerText || '').trim().endsWith('/harbor'))), 'Start an Agent…: New Agent with the prompt and the project filled in', await box.inputValue().catch(() => null))
  await p.keyboard.press('Escape'); await until(async () => !(await p.locator('.start-box textarea:visible').count()), 8000)
  await w.go()
  await w.press(p.locator('.rp [data-wrong=""] .rp-cite').filter({ hasText: 'I only asked for the last row.' }))
  ok(!!(await until(async () => (await kit.api('/fleet')).agents?.some((x) => x.sessionId && x.kind === 'claude'), 20000)), 'a quote opens the conversation it\'s from')
  await p.reload(); await w.go()

  // Not Now on a point.
  const clash = p.locator('.rp [data-wrong="clash"]')
  await w.press(clash.locator('[aria-haspopup="menu"]'))
  await w.press(clash.locator('[role="menuitem"]').filter({ hasText: 'Not Now' }))
  ok(!!(await until(async () => !(await clash.count()) && !(await w.says(p.locator('.rp-glance'))).includes('server/index.js'), 10000)), 'Not Now takes a counted point off a report too', await w.says(p.locator('.rp-glance')))

  // ---------- When it can't be ----------
  model.fails = { status: 429, message: 'This would exceed your rate limit. Try again later.' }
  await menu()
  await w.press(p.locator('.rp-head [role="menuitem"]').filter({ hasText: 'Write It Again' }))
  await visible(w.dlg.locator('[data-goes]'))
  await w.press(w.dlg.locator('[data-write="go"]'))
  await visible(p.locator('.rp-write[data-failed]'))
  const why = await w.says(p.locator('.rp-write[data-failed]'))
  ok(/couldn't be brought up to date/.test(why) && /limit/i.test(why) && await p.locator('.rp[data-by="model"]').count() === 1, 'at a limit: it says so, over the last one', why)
  await shot(p, `${tag}write-failed`)
  model.fails = null
  await w.press(p.locator('.rp-write [data-write="try"]'))
  await visible(w.dlg.locator('[data-goes]'))
  await w.press(w.dlg.locator('[data-write="go"]'))
  ok(!!(await until(async () => !(await p.locator('.rp-write:not([data-each])').count()) && !(await me('/insights/story')).job, 20000)), 'Try Again… writes it')

  // Something new since: Bring It Up to Date, with one press.
  const f = path.join(kit.data, 'insights', 'story.json')
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), at: new Date(+clock.at - 4 * 864e5).toISOString() }))
  await p.reload(); await w.go()
  const again = p.locator('[data-write="again"]')
  ok(await visible(again) && /\d+ conversations since, about [\d.]+K tokens with Opus 4\.5 and Haiku 4\.5\./.test(await w.says(p.locator('.rp-new'))), 'with something new since: how much, with which models, and the button', await w.says(p.locator('.rp-by')))
  const at = model.sent.length
  await w.press(again)
  ok(!!(await until(async () => /^Written today/.test(await w.says(p.locator('.rp-by'))), 20000)) && model.sent.length > at, 'pressed, it\'s brought up to date', await w.says(p.locator('.rp-by')))
  for (const width of [1280, 1000]) {
    await p.setViewportSize({ width, height: 820 }); await p.waitForTimeout(300)
    ok(await p.locator('.ip-body').first().evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `${width} wide: nothing runs off the side`)
  }
  ok(!withoutCutOff(w.errors).length, 'no page errors', w.errors)
  await w.ctx.close()
}

// ---------- On a phone ----------
{
  const w = await open(kit, { phone: true })
  await w.go()
  const { p } = w
  const prompts = p.locator('.rp .rp-prompt')
  ok(await p.locator('.rp[data-by="model"]').count() === 1 && await prompts.count() >= 2 && !(await p.locator('.rp-prompt blockquote').count()), 'phone: Prompts to Try are their titles', await w.says(w.part('prompts')))
  const x = await phoneFaults(p, '.rp')
  ok(!Object.keys(x).length, 'phone: it fits, with whole targets', x)
  if (PICTURES) await w.whole('written-phone')
  await w.press(prompts.first().locator('.rp-fold'))
  ok(await prompts.first().locator('blockquote').isVisible() && await prompts.first().locator('[data-does="agent"]').isVisible() && await p.locator('.rp-prompt blockquote').count() === 1, 'phone: a tap opens one')
  await shot(p, `${tag}write-phone-prompt`)
  await p.locator('.rp-head [aria-haspopup="menu"]').tap()
  await p.locator('.rp-head [role="menuitem"]').filter({ hasText: 'Write It Again' }).tap()
  await visible(w.dlg.locator('[data-goes]'))
  const y = await phoneFaults(p, '.mt-dialog')
  ok(!Object.keys(y).length, 'phone: what goes, and to whom, fits', y)
  await shot(p, `${tag}write-phone-ask`)
  await w.press(w.dlg.locator('button', { hasText: /^Cancel$/ }))
  await p.setViewportSize({ width: 320, height: 640 }); await p.waitForTimeout(400)
  ok(await p.locator('.ip-body').first().evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'phone: 320 wide, nothing runs off the side')
  await shot(p, `${tag}write-320`)
  ok(!withoutCutOff(w.errors).length, 'phone: no page errors', w.errors)
  await w.ctx.close()
}
// ---------- Long names ----------
{
  const LONG = { harbor: 'northwind-warehouse-migration-and-reporting-service', 'server/index.js': 'packages/warehouse-reporting/src/server/routes/monthly-stock-movements.controller.ts', Priya: 'Priyadarshini Venkataraghavan-Montgomery' }
  // (The point about that file was put away above: it's named in two others.)
  const longer = (j) => {
    const x = structuredClone(j)
    if (x.report) { x.report.wrong[0].title = 'Agents add more than you ask for to server/index.js'; x.report.areas[0].text = 'Most of it was in server/index.js.' }
    return JSON.parse(Object.entries(LONG).reduce((y, [k, v]) => y.replaceAll(k, v), JSON.stringify(x)))
  }
  const change = async (c) => { for (const u of [/\/api\/insights\/story$/, /\/api\/insights\/findings$/, /\/api\/insights\/you$/]) await changeAnswer(c, u, longer) }
  for (const phone of [false, true]) {
    const w = await open(kit, { phone, change })
    for (const tab of ['overview', 'meetings']) {
      await w.go(tab)
      if (phone && tab === 'overview') await w.press(w.p.locator('.rp-prompt .rp-fold').first())
      const says = await w.says(w.p.locator('.ip-body'))
      ok(says.includes(LONG.Priya) && (tab === 'meetings' || (says.includes(LONG.harbor) && says.includes(LONG['server/index.js']))), `long names, ${phone ? 'phone' : 'computer'}, ${tab}: there in full`, Object.fromEntries(Object.entries(LONG).map(([k, v]) => [k, says.includes(v)])))
      for (const width of phone ? [390, 320] : [1440, 1280]) {
        await w.p.setViewportSize({ width, height: phone ? 844 : 900 }); await w.p.waitForTimeout(300)
        const x = phone ? await phoneFaults(w.p, '.ip.phone') : await spills(w.p, '.ip')
        ok(!Object.keys(x).length && await w.p.locator('.ip-body').first().evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `long names, ${tab}, ${width} wide: nothing cut short or off the page`, x)
      }
      if (PICTURES) await w.whole(`long-${phone ? 'phone-' : ''}${tab}`)
    }
    ok(!withoutCutOff(w.errors).length, 'long names: no page errors', w.errors)
    await w.ctx.close()
  }
}
if (PICTURES) {
  for (const [name, o, tabs] of [['forest', { theme: 'forest' }, ['overview', 'meetings', 'usage']], ['berry-dark', { theme: 'berry', mode: 'dark' }, ['overview', 'usage']], ['dark-phone', { mode: 'dark', phone: true }, ['overview', 'usage']]]) {
    const w = await open(kit, o)
    for (const tab of tabs) { await w.go(tab); await w.whole(`${name}-${tab}`) }
    await w.ctx.close()
  }
}
await kit.stop?.()

// ---------- A first week, and nobody to write one ----------
{
  const { kit: small } = await kitFor('first', 'first')
  const w = await open(small)
  await w.go()
  const says = await w.says(w.p.locator('.rp'))
  ok(/Nothing can write it yet: sign in to Claude Code, run a model on this computer, or add a provider's key in Model Providers\./.test(says) && await w.offer.locator('button', { hasText: 'Model Providers' }).count() === 1, 'with no model: what it takes, and the way there', await w.says(w.offer))
  ok(!(await w.p.locator('[data-section="year"]').count()) && await w.p.locator('.ip-body').first().evaluate((e) => e.scrollHeight) < 2600, 'a first week\'s page is short', await w.p.locator('.ip-body').first().evaluate((e) => e.scrollHeight))
  if (PICTURES) await w.whole('first')
  await w.press(w.offer.locator('button'))
  ok(await visible(w.p.locator('.settings:visible, [class*="settings"]:visible').first()), 'the button opens Model Providers')
  await w.ctx.close()
  // Another computer of theirs with an older Bridge AI, shown here: it has no report to give.
  const old = await open(small, { change: (c) => c.route(/\/api\/insights\/story$/, (r) => r.fulfill({ status: 404, json: { error: 'Not found' } })) })
  await old.go()
  await visible(old.p.locator('.ip [data-older]'))
  ok(/^Bridge AI on this computer is older and doesn't have the report yet\. Update it to see it here\.$/.test(await old.says(old.p.locator('.ip [data-older]'))) && await old.p.locator('.ip .nm').count() === 1 && !(await old.p.locator('.ip .error-text').count()), 'an older computer shown here: it says so, with its numbers under it', await old.says(old.p.locator('.ip-body')))
  await old.ctx.close()
  await small.stop?.()
}
await model.close()
await b.close()
done()
