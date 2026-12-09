// Calculate and Convert in the app, in the browser named by BRIDGE_TEST_BROWSER (Chromium and WebKit
// in a full run), with a stand-in European Central Bank for currency rates.
//   ⌘K as you type: a percentage, a unit, a time somewhere else, a loan and a date worked out and
//   shown first, as a card (its kind, the working, No Model, the keys, Open Calculator), Return
//   copying the answer and ⌘Return it with its working; a number alone or a word: no answer; a
//   calculator by name opening at its form. With Tools switched off (no tool list from the
//   computer): still answered, the calculator still opens, and with no computer to fetch currency
//   rates, it says so.
//   The Tools page: Calculate and Convert in its own group, its box worked out as you type, Copy,
//   an answer opened as its form (changed, worked out again), the chips and a calculator of each kind's
//   form, a loan's schedule; currency saying it needs today's rates and fetching them only when asked
//   (the stand-in asked once, its date and when they were fetched said, the next conversion using them,
//   Refresh asking again, and the bank not answering said).
//   On a phone, 390 px wide: the Tools tab's Calculate tile, the box, a chip and a form, nothing wider
//   than the screen, each target big enough.
//   Nothing sent: no request leaves for another host, and none goes to the computer for a sum.
//   Screenshots in light and dark, on a computer and a phone.
import http from 'node:http'
import { startKit, checks, until, sleep, browser, page, shot as shotNow, noServiceWorker, tapPlace } from '../lib/harness.mjs'

const { ok, done } = checks('calc-ui')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const { calculate } = await import('../../shared/calc/index.js')

// The stand-in bank: its daily rates (or, while down, an error), and how many times it was asked.
let asked = 0
let down = false
const XML = `<?xml version="1.0" encoding="UTF-8"?><gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref"><Cube><Cube time='2026-12-04'><Cube currency='USD' rate='1.25'/><Cube currency='JPY' rate='160'/><Cube currency='GBP' rate='0.8'/><Cube currency='INR' rate='100'/><Cube currency='CHF' rate='0.95'/><Cube currency='AUD' rate='1.6'/></Cube></Cube></gesmes:Envelope>`
const bank = http.createServer((req, res) => { asked++; if (down) { res.writeHead(503); res.end(); return } res.writeHead(200, { 'content-type': 'text/xml' }); res.end(XML) })
await new Promise((r) => bank.listen(0, '127.0.0.1', r))
const kit = await startKit('calc-ui', { env: () => ({ BRIDGE_RATES_URL: `http://127.0.0.1:${bank.address().port}/eurofxref-daily.xml` }) })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// A screenshot once what's opening has finished fading in.
const shot = async (p, name) => {
  await p.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {})
  return shotNow(p, name)
}
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
// What the page copies, kept for the test (a browser in a test can't always read the clipboard).
const copies = (ctx) => ctx.addInitScript(() => { const got = window.__copied = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => { got.push(x) }, readText: async () => got.at(-1) || '' } }) })
const copied = (p) => p.evaluate(() => window.__copied.slice())
// Every request a page makes: what leaves for another host, and what the calculator asks the computer.
const watch = (p) => {
  const own = new URL(kit.url).host
  const w = { away: [], calc: [] }
  p.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.host !== own) w.away.push(r.url()); if (/\/api\/calc\//.test(u.pathname)) w.calc.push(u.pathname + u.search) })
  return w
}
const expected = (line) => calculate(line, { locale: 'en-US' })?.answer
const open = async (p) => {
  await p.keyboard.press(`${mod}+k`)
  await p.waitForSelector('.palette .pal-input input')
}
const typeIn = async (p, text) => {
  await p.locator('.pal-input input').fill(text)
  await sleep(250)
}
const first = (p) => p.locator('.pal-item').first()

try {
  await kit.api('/setup', { name: 'Tester' })

  await part('⌘K, as you type', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', before: copies })
    const w = watch(p)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await open(p)
    await typeIn(p, '15% of 2400')
    await p.locator('.pal-item[data-id="calc"]').waitFor({ timeout: 8000 })
    ok((await first(p).getAttribute('data-id')) === 'calc' && (await p.locator('.pal-group').first().innerText()).toUpperCase() === 'CALCULATE' && (await first(p).locator('.pal-calc-big').innerText()) === '360', 'typed "15% of 2400": the answer, 360, first, under Calculate', await first(p).innerText())
    ok(/Return|↩/.test(await first(p).innerText()) && /Copy/.test(await first(p).innerText()) && /No model · works offline/.test(await first(p).innerText()), 'it says Return copies it, and that it needs no model and works offline')
    ok(/percentages/i.test(await first(p).locator('.pal-calc-tag').innerText()) && (await first(p).locator('.pal-calc-expr').innerText()) === '15% of 2,400' && (await first(p).locator('.pal-calc-bd-item').count()) === 2 && (await first(p).locator('.pal-calc-open').count()) === 1, 'the card: what was worked out and its kind (Percentages), the working under the answer, Open Calculator', await first(p).innerText())
    await shot(p, `${tag}calc-palette`)
    await p.keyboard.press('Enter')
    ok(!!(await until(async () => (await copied(p)).includes('360'), 3000)) && /Copied 360/.test(await p.locator('.pal-flash').innerText().catch(() => '')), 'Return copies 360, and says so', await copied(p))
    ok(!!(await until(async () => !(await p.locator('.palette').count()), 3000)), 'then ⌘K closes')
    for (const [line, want] of [['3 ft in cm', '91.44 cm'], ['9am PT in London', expected('9am PT in London')], ['loan 300k 6.5% 30y', '1,896.20 / month'], ['days until 15 Dec', expected('days until 15 Dec')], ['1/2 + 1/3', '5/6'], ['100 f to c', '37.77778 °C']]) {
      await open(p)
      await typeIn(p, line)
      const got = await until(async () => { const t = await p.locator('.pal-item[data-id="calc"] .pal-calc-big').innerText().catch(() => null); return t === want ? t : null }, 5000)
      ok(!!got && (await first(p).getAttribute('data-id')) === 'calc', `"${line}": ${want}, first, as it's typed`, await first(p).innerText().catch(() => ''))
      await p.keyboard.press('Escape')
    }
    // ⌘Return: with its working.
    await open(p)
    await typeIn(p, 'loan 300k 6.5% 30y')
    await p.locator('.pal-item[data-id="calc"]').waitFor({ timeout: 5000 })
    ok(/money/i.test(await first(p).locator('.pal-calc-tag').innerText()) && /Interest/.test(await first(p).locator('.pal-calc-bd').innerText()) && /⌘↩/.test(await first(p).innerText()), 'a loan: Money, its interest under it, and ⌘↩ for the working', await first(p).innerText())
    await shot(p, `${tag}calc-palette-loan`)
    await p.keyboard.press(`${mod}+Enter`)
    ok(!!(await until(async () => (await copied(p)).some((x) => /= 1,896\.20 \/ month/.test(x) && /Interest: 382,636\.71/.test(x)), 3000)), '⌘Return copies the answer with its working (the interest, the total)', (await copied(p)).at(-1))
    await until(async () => !(await p.locator('.palette').count()), 3000)
    // Not a sum: no answer.
    await open(p)
    for (const line of ['2024', 'pdf', 'merge', 'pi']) {
      await typeIn(p, line)
      ok(!(await p.locator('.pal-item[data-id="calc"]').count()), `"${line}": no answer (a number alone, a word, a constant without a number stay searches)`)
    }
    // A calculator by name: its form.
    await typeIn(p, 'mortgage')
    const calcRow = p.locator('.pal-item[data-id^="c:mortgage"]')
    await calcRow.waitFor({ timeout: 5000 })
    ok(/Mortgage/.test(await calcRow.innerText()) && (await p.locator('.pal-group', { hasText: /Calculators/i }).count()) === 1, 'typed "mortgage": the Mortgage calculator, under Calculators')
    await p.evaluate(() => { window.__toolAsked = []; window.addEventListener('bridge-tool', (e) => window.__toolAsked.push(e.detail)) })
    await calcRow.click()
    const dlg = p.locator('.tl-dialog[data-tool="calc"]')
    const asked = await p.evaluate(() => window.__toolAsked)
    // (Not kept aside for the dialog to take as it's drawn: React can draw it more than once before
    // it shows, and the second found nothing, so the plain box opened. In WebKit on CI, and in
    // Chromium with its processor slowed 20 times, about one pick in ten.)
    ok(asked.length === 1 && asked[0].id === 'calc' && asked[0].start?.calc === 'mortgage', 'picked: what to open it at goes with the word that opens it', asked)
    await dlg.locator('.cc-form[data-calc="mortgage"]').waitFor({ timeout: 8000 })
    ok(/\/ month/.test(await dlg.locator('.cc-big').innerText()), 'picked: Calculate and Convert opens at the Mortgage form, already worked out', await dlg.locator('.cc-big').innerText())
    await p.keyboard.press('Escape')
    await until(async () => !(await p.locator('.tl-dialog').count()), 3000)
    // Kg to lbs, by Toffeekit's name for it: the converter at kilograms to pounds.
    await open(p)
    await typeIn(p, 'kg to lbs converter')
    await p.locator('.pal-item[data-id^="c:convert"]').first().click({ timeout: 5000 })
    await dlg.locator('.cc-form[data-calc="convert"]').waitFor({ timeout: 8000 })
    ok((await dlg.locator('#cc-from').inputValue()) === 'kg' && (await dlg.locator('#cc-to').inputValue()) === 'lb', 'a converter by its other name ("kg to lbs converter") opens set up for it', [await dlg.locator('#cc-from').inputValue(), await dlg.locator('#cc-to').inputValue()])
    await p.keyboard.press('Escape')
    await until(async () => !(await p.locator('.tl-dialog').count()), 3000)
    // Open Calculator, from the card: the box with what was typed in it.
    await open(p)
    await typeIn(p, '$100 + 20%')
    await p.locator('.pal-item[data-id="calc"] .pal-calc-big', { hasText: '$120' }).waitFor({ timeout: 5000 })
    await p.locator('.pal-calc-open').click()
    await dlg.locator('#cc-line').waitFor({ timeout: 8000 })
    ok((await dlg.locator('#cc-line').inputValue()) === '$100 + 20%' && (await dlg.locator('.cc-big').innerText()) === '$120' && !(await p.locator('.palette').count()), 'Open Calculator: ⌘K closes, the calculator opens with "$100 + 20%" in it, $120', await dlg.innerText())
    await p.keyboard.press('Escape')
    ok(!w.away.length && !w.calc.length, 'nothing sent while typing: no request to another host, none to the computer for a sum', w)
    ok(!errors.length, 'no page errors', errors)
    // Dark.
    const d = await page(b, kit.url, { mode: 'dark', before: copies })
    await d.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await open(d.p)
    await typeIn(d.p, 'EMI on ₹50 lakh at 9% for 20 years')
    await d.p.locator('.pal-item[data-id="calc"]').waitFor({ timeout: 5000 })
    ok((await d.p.locator('.pal-calc-big').innerText()).replace(/ /g, ' ') === '₹44,986 / month' && /₹57\.97 lakh/.test((await d.p.locator('.pal-calc-bd').innerText()).replace(/ /g, ' ')), 'EMI on ₹50 lakh at 9% for 20 years: ₹44,986 a month, the interest in lakh, in dark too')
    const card = await d.p.locator('.pal-calc-card').evaluate((e) => getComputedStyle(e).backgroundColor)
    ok(!/255, 255, 255/.test(card), 'its card dark in dark', card)
    await shot(d.p, `${tag}calc-palette-dark`)
    await d.ctx.close()
    await ctx.close()
  })

  await part('Tools switched off', async () => {
    await kit.api('/settings', { tools: { on: false } }, 'PATCH')
    ok(!!(await until(async () => (await kit.api('/config')).features.tools === false, 5000)), 'Tools switched off (Settings › You)')
    // (No service worker, so a request can be made to fail here.)
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', before: async (c) => { await copies(c); await noServiceWorker(c) } })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await open(p)
    await typeIn(p, '15% of 2400')
    const got = await until(async () => (await p.locator('.pal-item[data-id="calc"] .pal-calc-big').innerText().catch(() => null)) === '360', 5000)
    ok(!!got && (await first(p).getAttribute('data-id')) === 'calc', 'off (no tool list from the computer): ⌘K still works it out, first')
    await p.keyboard.press('Enter')
    ok(!!(await until(async () => (await copied(p)).includes('360'), 3000)), 'and Return copies it')
    await until(async () => !(await p.locator('.palette').count()), 3000)
    // The calculator by name, with no tool list: it opens.
    await open(p)
    await typeIn(p, 'calculate and convert')
    await p.locator('.pal-item[data-id="t:calc"]').click({ timeout: 5000 })
    const dlg = p.locator('.tl-dialog[data-tool="calc"]')
    await dlg.locator('#cc-line').waitFor({ timeout: 8000 })
    await dlg.locator('#cc-line').fill('2026-12-07')
    ok(/December 7, 2026/.test(await dlg.locator('.cc-big').innerText()), 'off: Calculate and Convert still opens by name, and works (2026-12-07 is a date, not a sum)', await dlg.locator('.cc-big').innerText())
    // No computer to fetch the rates: said, not a failed request.
    await p.route('**/api/calc/rates*', (r) => r.abort())
    await dlg.locator('#cc-line').fill('100 usd in eur')
    await dlg.locator('.cc-need .btn', { hasText: 'Get today\'s rates' }).click({ timeout: 4000 })
    ok(!!(await until(async () => /rates come through your computer, and there isn't one connected/.test(await dlg.locator('.cc-err').innerText().catch(() => '')), 5000)), 'no computer answering: Get Today\'s Rates says the rates come through the computer, and there isn\'t one', await dlg.innerText())
    await shot(p, `${tag}calc-tools-off`)
    await p.unroute('**/api/calc/rates*')
    const kept = await kit.api('/calc/rates?kept=1').then(() => true, () => false)
    ok(kept && asked === 0, 'with Tools off the computer still answers for the calculator\'s rates (asked here without fetching)', { kept, asked })
    await p.keyboard.press('Escape')
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
    await kit.api('/settings', { tools: { on: true } }, 'PATCH')
    ok(!!(await until(async () => (await kit.api('/config')).features.tools === true, 5000)), 'on again')
  })

  await part('the Tools page', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', before: copies })
    const w = watch(p)
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
    await p.waitForSelector('.tl-tile[data-tool="calc"]', { timeout: 15000 })
    ok((await p.locator('.tl-group[data-group="calc"] .tl-tile[data-tool="calc"] .tl-name').innerText()) === 'Calculate and Convert' && (await p.locator('.tl-cats .tl-cat[data-cat="calc"]').count()) === 1, 'Calculate and Convert, in a group and a category of its own')
    await p.locator('.tl-tile[data-tool="calc"]').click()
    const dlg = p.locator('.tl-dialog[data-tool="calc"]')
    await dlg.waitFor({ timeout: 8000 })
    ok(await dlg.evaluate((e) => document.activeElement?.id === 'cc-line'), 'its box is ready to type in as it opens')
    ok((await dlg.locator('.cc-try button').count()) >= 4 && /Pick a kind/.test(await dlg.innerText()), 'empty: lines to try, and the kinds of calculator to pick from')
    await shot(p, `${tag}calc-tools-empty`)
    await dlg.locator('.cc-try button', { hasText: '3 ft in cm' }).click()
    ok((await dlg.locator('.cc-big').innerText()) === '91.44 cm', 'a line to try, tried')
    await dlg.locator('#cc-line').fill('EMI on ₹50 lakh at 9% for 20 years')
    await dlg.locator('.cc-big').filter({ hasText: '44,986' }).waitFor({ timeout: 4000 })
    ok((await dlg.locator('.cc-rows').innerText()).replace(/ /g, ' ').includes('₹57.97 lakh') && (await dlg.locator('.cc-table summary').count()) === 1, 'the EMI, the interest in lakh, and its schedule a year at a time')
    await dlg.locator('.cc-table summary').click()
    ok((await dlg.locator('.cc-table tbody tr').count()) === 20 && /₹0\.00$/.test((await dlg.locator('.cc-table tbody tr').last().innerText()).trim()), 'the schedule: 20 years, nothing left at the end')
    await shot(p, `${tag}calc-tools-emi`)
    await dlg.locator('.cc-ans .btn.primary').click()
    ok(!!(await until(async () => (await copied(p)).some((x) => x.replace(/ /g, ' ') === '₹44,986'), 3000)) && /Copied/.test(await dlg.locator('.cc-ans .btn.primary').innerText()), 'Copy: the answer, and it says Copied', await copied(p))
    // As a form, changed.
    await dlg.locator('.btn', { hasText: 'Open as a form' }).click()
    await dlg.locator('.cc-form[data-calc="loan"]').waitFor({ timeout: 4000 })
    ok((await dlg.locator('#cc-amount').inputValue()) === '5000000' && (await dlg.locator('#cc-rate').inputValue()) === '9' && (await dlg.locator('#cc-years').inputValue()) === '20', 'Open as a form: the loan\'s form with what was typed in its fields')
    await dlg.locator('#cc-rate').fill('8.5')
    ok(!!(await until(async () => /43,391\D/.test(await dlg.locator('.cc-big').innerText()), 3000)), 'a field changed: worked out again (8.5%: ₹43,391)', await dlg.locator('.cc-big').innerText())
    await dlg.locator('#cc-years').fill('')
    ok(!!(await until(async () => /Fill in Years/.test(await dlg.locator('.cc-need').innerText().catch(() => '')), 3000)) && !(await dlg.locator('.tl-error').count()), 'a field emptied: it says which to fill in (not as an error)', await dlg.innerText())
    await dlg.locator('.cc-back').click()
    // A chip and a form of each kind.
    for (const [m, id, check] of [['units', 'convert', /cm$/], ['dates', 'until', /days?$|Today/], ['grades', 'gpa', /^\d\.\d\d$/], ['saas', 'mrr', /MRR$/], ['percent', 'percent', /^360$/], ['money', 'tip', /^\d/], ['business', 'margin', /%$/], ['maths', 'quadratic', /^x = /]]) {
      await dlg.locator(`.cc-modes .tl-cat[data-mode="${m}"]`).click()
      await dlg.locator(`.cc-calc[data-calc="${id}"]`).click()
      await dlg.locator(`.cc-form[data-calc="${id}"] .cc-big`).waitFor({ timeout: 4000 })
      const a = await dlg.locator('.cc-big').innerText()
      ok(check.test(a), `${m}: ${id}'s form, worked out as it opens`, a)
      if (m === 'units') await shot(p, `${tag}calc-tools-form`)
      await dlg.locator('.cc-back').click()
    }
    ok(!w.calc.length && !w.away.length, 'nothing sent: no request for any of it', w)
    // What was copied, offered again while the box is empty.
    await dlg.locator('#cc-line').fill('')
    ok((await dlg.locator('.cc-earlier .btn', { hasText: 'EMI on ₹50 lakh at 9% for 20 years' }).count()) === 1, 'emptied: what was copied earlier, offered again', await dlg.locator('.cc').innerText())

    // Currency: only when asked.
    await dlg.locator('#cc-line').fill('100 usd in eur')
    await dlg.locator('.cc-need').waitFor({ timeout: 4000 })
    ok(/need the internet/.test(await dlg.locator('.cc-need').innerText()) && asked === 0 && !w.calc.length, 'currency: says it needs today\'s rates, and fetches nothing by itself', { asked, calc: w.calc })
    await shot(p, `${tag}calc-tools-currency-ask`)
    await dlg.locator('.cc-need .btn', { hasText: 'Get today\'s rates' }).click()
    await dlg.locator('.cc-big').waitFor({ timeout: 8000 })
    ok((await dlg.locator('.cc-big').innerText()).replace(/ /g, ' ') === '€80.00' && asked === 1 && /2026-12-04/.test(await dlg.locator('.cc-rows').innerText()) && /Fetched/.test(await dlg.locator('.cc-rows').innerText()), 'asked: the bank asked once, 100 USD is €80.00, the rates\' date and when they were fetched said', { asked, rows: await dlg.locator('.cc-rows').innerText() })
    await dlg.locator('#cc-line').fill('$250 to inr')
    ok(!!(await until(async () => (await dlg.locator('.cc-big').innerText()).replace(/ /g, ' ') === '₹20,000.00', 3000)) && asked === 1, 'the next conversion uses them, asking nothing more')
    await shot(p, `${tag}calc-tools-currency`)
    down = true
    await dlg.locator('.btn', { hasText: 'Refresh rates' }).click()
    ok(!!(await until(async () => /didn't come \(503\)/.test(await dlg.locator('.cc-err').innerText().catch(() => '')), 6000)) && asked === 2, 'Refresh asks again; the bank not answering is said, the last rates kept', await dlg.innerText())
    down = false
    ok(!w.away.length, 'and nothing went anywhere but the computer (which asked the bank)', w.away)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()

    // Dark.
    const d = await page(b, kit.url, { mode: 'dark', before: copies })
    await d.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await d.p.locator('.rail-nav-btn', { hasText: 'Tools' }).click()
    await d.p.locator('.tl-tile[data-tool="calc"]').click({ timeout: 15000 })
    await d.p.locator('#cc-line').fill('9am PT in London')
    await d.p.locator('.cc-big').waitFor({ timeout: 4000 })
    const bg = await d.p.locator('.cc-ans').evaluate((e) => getComputedStyle(e).backgroundColor)
    ok(!/255, 255, 255/.test(bg), 'in dark, dark', bg)
    await shot(d.p, `${tag}calc-tools-dark`)
    await d.ctx.close()
  })

  await part('on a phone', async () => {
    for (const mode of ['light', 'dark']) {
      const { ctx, p, errors } = await page(b, kit.url, { phone: true, mode, before: copies })
      const w = watch(p)
      await tapPlace(p, 'tools', { timeout: 20000 })
      await p.waitForSelector('.tl-tile[data-tool="calc"]', { timeout: 15000 })
      await p.locator('.tl-tile[data-tool="calc"]').tap()
      const dlg = p.locator('.tl-dialog[data-tool="calc"]')
      await dlg.waitFor({ timeout: 8000 })
      await dlg.locator('#cc-line').fill('18% tip on $142 for 4')
      await dlg.locator('.cc-big').waitFor({ timeout: 4000 })
      const wide = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      ok((await dlg.locator('.cc-big').innerText()) === '$41.89 each' && /\$25\.56/.test(await dlg.locator('.cc-rows').innerText()) && !wide, `${mode}: on the phone, 18% tip on $142 for 4 is $41.89 each (tip $25.56), nothing wider than the screen`, await dlg.innerText())
      await shot(p, `${tag}calc-phone-${mode}`)
      const small = await dlg.locator('.cc-modes .tl-cat, .cc-ans .btn, .cc-try .btn').evaluateAll((l) => l.filter((e) => e.getBoundingClientRect().height < 32).length)
      ok(small === 0, `${mode}: its chips and buttons big enough to tap`, small)
      await dlg.locator('.cc-modes .tl-cat[data-mode="dates"]').tap()
      await dlg.locator('.cc-calc[data-calc="until"]').tap()
      await dlg.locator('#cc-date').fill('Christmas')
      ok(!!(await until(async () => (await dlg.locator('.cc-big').innerText()) === expected('days until christmas'), 3000)) && !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${mode}: a form on the phone (Days Until: Christmas)`, await dlg.locator('.cc-big').innerText().catch(() => ''))
      await shot(p, `${tag}calc-phone-form-${mode}`)
      ok(!w.away.length && !w.calc.length && !errors.length, `${mode}: nothing sent, no page errors`, { w, errors })
      await ctx.close()
    }
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await b.close()
  kit.stop()
  bank.close()
}
process.exit(done().fail ? 1 : 0)
