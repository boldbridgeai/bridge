// The one card (src/card/): under Bridge AI's icon in the menu bar (the system tray on Windows), and
// under a phone's top bar, in the browser named by BRIDGE_TEST_BROWSER.
// First its rules, with no app: what can be answered from it (a Yes only with all of what it's about,
// which the computer says only when it's sure: a short command, a long one, Codex's, and not one the
// agent cut short), what's never answered (a computer that's offline, a sign-in, a question from an
// older Bridge AI), what's at work here and on another computer, the meeting that's on or next, Focus,
// the first day, a plan about to run out; and where its window goes on each screen.
// Then its page (?card=1) as the desktop app has it: nothing drawn or asked while it's closed; drawn at
// once from what the app has; each state of it, nothing wider than it; Enter as it opens does nothing,
// nor a double click, nor a click as something moves its buttons; what it couldn't find out said as that,
// never as nothing; the arrows, Home, End and Esc; a long command read to its end before Yes; what an
// answer sends and what's said when it isn't taken; a question answered somewhere else, which leaves its place
// without its answers and nothing moving under the pointer, and one answered here too late, which is said as
// that and never as a mistake; blank lines round a command, not drawn, and what's under some, still to be read; what each part asks the app for, by name; a call,
// Not This One; Screenshot's words when it can't; Pass It's devices; the first day.
// Its window (desktop/card.js, menubar.js), with a page of this browser's standing in for Electron's:
// how long it takes to open, where, what closes it, what it may ask for, the picture without it, the
// menu when it can't come, its window let go, the glyph's dot and time. On a phone: Bridge AI's icon
// opens it (a count, the recording's time), whole at 390 and 320 px, with everything the old bar had
// (a recording's Stop first, Focus, Notification sounds), and in the iPhone app no lock screen card
// (one from before taken down), Android's notification as ever. Last, in real Electron, a stand-in for the Tray and a window never shown: a click opens it, a
// right click the menu, how long it takes, closed by a click elsewhere and by Esc, its window let go
// after ten minutes, the menu when it can't come, and only the names it knows done.
import path from 'node:path'
import { createRequire } from 'node:module'
import { checks, startKit, electronBin, browser, page, press, until, sleep, shot, spills, phoneFaults, noServiceWorker, ROOT, TEST } from '../lib/harness.mjs'
import { STATES, NEEDS, WORK, ON, NEXT, LONG, mapOf, needsOf, answersFor, asDesktop, pageWindow } from '../lib/smartcard.mjs'
import { cardOf, howTo, isNo, meetingOf } from '../../src/card/cardof.js'
import { asItem } from '../../shared/focus.js'

const { ok, skip, done } = checks('smart-card')
const require = createRequire(import.meta.url)
const { PANEL } = require(path.join(ROOT, 'desktop', 'overapps.js')) // (a panel on a Mac only)
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- its rules ----------
await part('the rules', async () => {
  const how = (n, o = {}) => howTo({ ...NEEDS[n], ...o })
  ok(how('push').how === 'pick' && how('push').all === 'git push origin release-notes' && how('long').all === LONG, 'a permission is answered here with all of what it would run, however long', how('push'))
  const cut = how('cut')
  ok(cut.how === 'open' && cut.cut && cut.no?.title === 'No', "one it can't show whole: read where the agent is, and only No is taken here", cut)
  {
    const only = cardOf({ needs: { ...needsOf(), letIn: [{ id: 'd1', name: 'Kitchen iPad', kind: 'phone' }], folders: [{ folder: '/work/team', bot: { id: 'b', name: 'Scout' } }] } }).needs
    ok(only.total === 2 && only.ask?.kind === 'letIn' && only.ask.it.name === 'Kitchen iPad' && cardOf({ needs: { ...needsOf(NEEDS.push), letIn: [{ id: 'd1' }] } }).needs.ask === null, 'with no agent waiting, what a device, a bot or another app asks is named; behind an agent it is counted', only)
  }
  ok(how('push', { whole: undefined }).how === 'open', 'and so is one from a computer with an older Bridge AI, which can\'t say')
  ok(how('which').how === 'pick' && how('which').all === null, 'a question with a few answers: those')
  ok(how('away').how === 'off' && how('signin').how === 'open' && how('push', { old: true }).how === 'open' && how('push', { answers: null }).how === 'open' && how('fail').how === 'reply' && how('fail', { reopen: true }).how === 'again', "an offline computer's, a sign-in, an older computer's, one with no simple answers: not answered from here; a failed run takes a reply, one that couldn't reopen Try Again")
  const { question } = await import('../../server/notify.js')
  const rule = '─'.repeat(80)
  const claude = (cmd) => ['✻ hi', '', rule, ' Bash command', '', ...cmd.map((l) => `   ${l}`), '   Run it', '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. Yes, always', '   3. No, and tell Claude what to do differently (esc)', ''].join('\r\n')
  const lines = Array.from({ length: 30 }, (_, i) => `step-${i + 1} && \\`)
  ok(question(claude(['git push'])).whole?.startsWith('git push') && lines.every((l) => question(claude(lines)).whole?.includes(l)), 'the computer gives all of a command it shows whole, thirty lines too')
  ok(question(claude(['git push', '… +12 lines'])).whole === null && question(claude(['git push']).split('\r\n').slice(3).join('\r\n')).whole === null, 'and says none when the agent cut it short, or its top is off the screen')

  // What wouldn't show as it is: as its code, and no Yes under it. A plan's Yes says what it does.
  const odd = question(claude(['echo ok \u202e# only a check', 'npm\u200brun\u3164all']))
  ok(odd.whole === null && odd.simple.map((o) => o.title).join() === 'No' && /⟨U\+202E⟩/.test(odd.text) && question(claude(['echo "⚠️ done 👩‍💻 日本語"'])).whole?.includes('👩‍💻'), 'a character that turns text around or shows as nothing is shown as its code, with no Yes for it here; emoji and other languages are as ever', odd)
  const plan = question([rule, ' Ready to code?', '', ' Rewrite the importer', '', ' Would you like to proceed?', ' ❯ 1. Yes, and auto-accept edits', '   2. Yes, and manually approve edits', '   3. No, keep planning', ''].join('\r\n'))
  ok(plan.simple.map((o) => o.title).join('|') === 'Yes, and auto-accept edits|No', "a plan's Yes says it accepts the edits too", plan.simple)
  ok([['No', true], ['Deny', true], ['No sandbox', false], ["Don't ask again", false], ['Yes', false]].every(([title, is]) => isNo({ title }) === is) && how('cut', { answers: [{ n: '1', title: 'No sandbox' }] }).no === null, 'only a plain No is a No')
  // What another computer sends, held to its shape.
  const bent = [{ ...NEEDS.push, whole: { a: 1 }, about: ['x'], agent: { title: { b: 2 } }, answers: [{ n: '1', title: { c: 3 } }, null] }, null, 'x', { id: 'q' }, { ...NEEDS.push, id: 'z@1', agent: null, whole: 'rm \u202e x' }].map(asItem)
  ok(bent[0].whole === null && bent[0].about === null && bent[0].agent.title === null && bent[0].answers === null && !bent[1] && !bent[2] && !bent[3] && bent[4].whole === null && bent[4].agent.title === null, "an item that isn't in shape is made to be, or left out", bent)
  // Not known is never nothing.
  const lookAt = (o) => cardOf({ ...STATES.quiet, jobs: null, ...o })
  ok(lookAt({}).check === null && lookAt({ needs: null }).check === 'first' && lookAt({ needs: null, lost: 1 }).check === 'failed' && lookAt({ lost: 2 }).check === null && lookAt({ lost: 3 }).check === 'old' && !cardOf({ ...STATES.first, needs: null }).first, "what needs you not known yet, not to be had, or from a while ago is said as that")
  ok(lookAt({ needs: { ...needsOf(), devices: [{ id: null, online: true }, { id: 'm2', name: 'Travel laptop', online: false }] } }).away.join() === 'Travel laptop', "and so is another computer that can't be heard")

  const of = (s, o) => cardOf({ ...STATES[s], jobs: STATES[s].jobs, time: (x) => x, ...o })
  const busy = of('busy')
  ok(busy.needs.total === 5 && busy.needs.items.length === 3 && busy.working.length === 6 && busy.working.find((a) => a.name === WORK.import.name).device === 'Office mini' && busy.working.filter((a) => a.device).length === 1, 'what needs you counted as the inbox counts it; what works here and elsewhere, only the other computer named', { total: busy.needs.total, working: busy.working.length })
  ok(busy.meeting.id === ON.id && meetingOf([NEXT, ON]).id === ON.id && meetingOf([NEXT], { focus: true }) === null && of('recording').meeting.id === NEXT.id, 'the meeting on now before the next, none to come with Focus on, and never the one being recorded')
  const map = mapOf([{ ...WORK.build, status: 'done', subagents: { count: 2, items: [{ title: 'Checking the totals' }] } }])
  ok(cardOf({ map }).working[0]?.name === 'Checkout build', 'one whose turn is over while its subagents work is at work')
  ok(of('first').first && !of('quiet').first && !cardOf({ ...STATES.first, kinds: [{ kind: 'claude' }] }).first && cardOf({ ...STATES.first, calls: STATES.recording.calls }).first && !cardOf({ ...STATES.first, kinds: null }).first, 'the first day only when there is no agent and none to start (never guessed), and still while its first meeting is recorded')
  const usage = (pct) => ({ name: 'Claude', tight: { pct, label: 'Week', resetsAt: null } })
  ok(of('quiet', { usage: usage(8) }).limit?.pct === 8 && !of('quiet', { usage: usage(24) }).limit, 'a plan about to run out is said, one that has room never')

  ok(of('review').needs.total === 0 && of('review').needs.review === 2 && of('review', { focus: true }).needs.review === 0 && busy.needs.review === 1, 'finished work to look over is said beside it, never counted as needing you, and not with Focus on', of('review').needs)

  const { placeCard, roomFor } = require(path.join(ROOT, 'desktop', 'card.js'))
  const mac = { x: 0, y: 25, width: 1440, height: 875 }, win = { x: 0, y: 0, width: 1920, height: 1040 }
  const mid = placeCard({ at: { x: 700, y: 0, width: 32, height: 24 }, area: mac, w: 384, h: 500 })
  const edge = placeCard({ at: { x: 1420, y: 0, width: 32, height: 24 }, area: mac, w: 384, h: 500 })
  const low = placeCard({ at: { x: 1700, y: 1044, width: 24, height: 32 }, area: win, w: 384, h: 500 })
  ok(mid.x === 524 && mid.y === 25 && edge.x + 384 - 18 === 1432 && low.y + 500 - 28 === 1032 && low.x + 384 - 18 <= 1912, "under the icon and centred on it, kept on the screen at its edge, over it at Windows' taskbar", { mid, edge, low })
  ok(roomFor({ height: 600 }) < 600, 'never taller than the screen')
})

// ---------- its page, as the desktop app has it ----------
const { b, which } = await browser()
const kit = await startKit('smart-card')
const dataOf = (S, more = {}) => ({ calls: S.calls, needs: S.needs, map: S.map, kinds: S.kinds, jobs: S.jobs, can: { shot: true, dock: false, hide: true }, word: 'Menu Bar', platform: 'darwin', ...more })
async function cardPage(name, o = {}) {
  let S = STATES[name]
  let asked
  const { ctx, p, errors } = await page(b, `${kit.url}/?card=1`, { width: 384, height: 780, ...o, before: async (ctx) => { asked = await answersFor(ctx, () => S); await asDesktop(ctx, { shot: o.shot }) } })
  await p.waitForFunction(() => window.__did?.some((x) => x[0] === 'loaded'), null, { timeout: 20000 })
  const open = async (n = 1, more) => { await p.evaluate((m) => window.__card(m), { open: n, data: dataOf(S, more), room: 720 }); await p.locator('.gcard').waitFor({ timeout: 5000 }) }
  if (!o.closed) await open()
  return { ctx, p, errors, asked, open, state: (x) => { S = typeof x === 'string' ? STATES[x] : x }, did: () => p.evaluate(() => window.__did.filter((x) => x[0] === 'do').map((x) => x.slice(1))), all: () => p.evaluate(() => window.__did) }
}
const posts = (asked) => asked.filter(([m]) => m === 'POST')
const settled = (p) => p.waitForTimeout(550)

await part('closed, opened and closed', async () => {
  const c = await cardPage('needs', { closed: true })
  await sleep(1500)
  const quiet = c.asked.filter(([, u]) => /\/(calls|needs-you|agent-map|quota|tools\/jobs|passit)$/.test(u)).length
  ok(quiet === 0 && !(await c.p.locator('.gcard').count()), `${which}: closed, it draws nothing and asks for nothing`, c.asked)
  await c.p.evaluate((m) => { window.__card(m); window.__at = { drawn: !!document.querySelector('.gcard'), sized: window.__did.filter((x) => x[0] === 'size').at(-1) } }, { open: 7, data: dataOf(STATES.needs), room: 720 })
  const at = await c.p.evaluate(() => window.__at)
  ok(at.drawn && at.sized?.[1] === 7 && at.sized[2] === 384 && at.sized[3] > 400, `${which}: told to open, it's drawn from what the app has and its size said before anything is asked`, at)
  await c.p.evaluate(() => window.__card({ shown: 7 }))
  ok(!!(await until(async () => (await c.all()).some((x) => x[0] === 'drawn' && x[1] === 7), 3000, 50)), `${which}: shown, it says when it's painted`)
  await c.p.waitForTimeout(300)
  await c.p.keyboard.press('Escape')
  ok((await c.all()).at(-1)[0] === 'close', `${which}: Esc closes it`)
  await c.p.evaluate(() => window.__card({ open: 0 }))
  const n = c.asked.length
  await sleep(4500)
  ok(!(await c.p.locator('.gcard').count()) && c.asked.length === n, `${which}: closed again, nothing more is asked`, c.asked.slice(n))
  ok(!c.errors.length, `${which}: no errors on its page`, c.errors)
  await c.ctx.close()
})

await part('each state', async () => {
  for (const s of Object.keys(STATES)) {
    const c = await cardPage(s)
    await c.p.waitForTimeout(400)
    const sp = await spills(c.p, '.gcard')
    const size = await c.p.evaluate(() => { const r = document.querySelector('.gcard').getBoundingClientRect(); return { w: r.width, h: r.height, wider: [...document.querySelectorAll('.gcard *')].filter((e) => { const x = e.getBoundingClientRect(); return x.width && (x.right > r.right + 1 || x.left < r.left - 1) }).length } })
    ok(!sp.length && size.w === 348 && size.h <= 720 && !size.wider && !c.errors.length, `${which}: ${s}: whole, and nothing past its edges`, { sp, size, errors: c.errors })
    await c.ctx.close()
  }
  const c = await cardPage('busy')
  const said = await c.p.locator('.gcard').innerText()
  ok(/Needs You\s*5/.test(said) && /3 more/.test(said) && /Working\s*7/.test(said) && /62%/.test(said), `${which}: a busy day: what needs you counted with the rest behind one row, and what's at work`, said.slice(0, 300))
  await c.ctx.close()
  const rv = await cardPage('review')
  const calm = await rv.p.locator('.gc-calm').innerText()
  await rv.p.getByRole('button', { name: '2 to review' }).click()
  ok(/Nothing needs you/.test(calm) && (await rv.did())[0][0] === 'needs', `${which}: finished work to look over: how much, quietly, and it opens Needs You`, calm)
  await rv.ctx.close()
  const o = await cardPage('other')
  ok((await o.p.locator('.gc-doing small').allInnerTexts()).join() === 'on Office mini', `${which}: an agent on another computer says which, one on this computer doesn't`)
  await o.ctx.close()
})

await part("another computer's, come wrong", async () => {
  const wrong = { 'its command': { whole: { a: 1 }, about: ['x'] }, 'an answer': { answers: [{ n: '1', title: { a: 1 } }, { n: '3', title: 'No', no: true }] }, 'no agent': { agent: undefined }, 'its words': { text: { a: 1 }, device: {} } }
  const c = await cardPage('needs', { closed: true })
  let n = 0
  for (const [what, w] of Object.entries(wrong)) {
    c.state({ ...STATES.needs, needs: needsOf({ ...NEEDS.push, machine: 'm1', device: 'Office mini', ...w }, NEEDS.fail) })
    const said = await c.open(++n).then(() => c.p.locator('.gcard').innerText(), () => 'no card')
    ok(/Website copy/.test(said) && !/\[object/.test(said), `${which}: an item that came wrong (${what}) costs its own words, never the card`, said)
    await c.p.evaluate(() => window.__card({ open: 0 })).catch(() => {})
  }
  ok(!c.errors.length, `${which}: and no error in its page`, c.errors)
  await c.ctx.close()
})

await part('nothing by accident', async () => {
  const c = await cardPage('needs')
  ok(await c.p.evaluate(() => document.activeElement.classList.contains('gcard')), `${which}: the card has the focus as it opens, none of its buttons`)
  await c.p.keyboard.press('Enter'); await settled(c.p); await c.p.keyboard.press('Enter'); await c.p.keyboard.press('Space')
  ok(!posts(c.asked).length && !(await c.did()).length, `${which}: Enter as it opens answers nothing, then or a moment later`)
  // The pointer over a row: a double click opens it, and doesn't answer what came under it.
  await c.p.locator('button.gc-need').first().dblclick()
  await c.p.waitForTimeout(100)
  ok(!posts(c.asked).length && (await c.p.locator('.gc-need.open b').first().innerText()) === 'Invoice import', `${which}: a double click on a row opens it and answers nothing`)
  await c.p.evaluate(() => document.querySelector('.gc-need.open .btn').click())
  const early = posts(c.asked).length
  c.state('needs')
  await c.p.locator('button.gc-need', { hasText: 'Release notes' }).click()
  await c.p.evaluate(() => document.querySelector('.gc-need.open .btn').click())
  ok(early === 0 && !posts(c.asked).length, `${which}: nor does a click the moment a question appears`)
  await settled(c.p)
  await c.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).click()
  ok(!!(await until(() => posts(c.asked).length === 1, 3000, 50)), `${which}: a click that's meant does`)
  const [, url, body] = posts(c.asked)[0]
  ok(url === '/api/needs-you/answer' && body.paneId === 'p1' && body.seq === 4 && body.qid === 'q1' && body.n === '1' && body.shown === 'git push origin release-notes', `${which}: over the inbox's own way: the agent, the question it was, all of what was on show, and the answer`, { url, body })
  await until(async () => !(await c.p.locator('.gcard', { hasText: 'Release notes' }).count()), 3000, 50)
  ok((await c.p.locator('.gc-needs h3').innerText()).replace(/\s+/g, ' ') === 'Needs You 2', `${which}: it's off the card at once, though the list still has it`)
  ok(await c.p.evaluate(() => document.activeElement.classList.contains('gcard')), `${which}: and the focus is the card's again, not on the next question`)
  await settled(c.p)
  await c.p.locator('.gc-need.open .btn', { hasText: "Each customer's" }).click()
  await until(() => posts(c.asked).length === 2, 3000, 50)
  ok(posts(c.asked)[1]?.[1] === '/m/m1/api/needs-you/answer', `${which}: one on another computer, to that computer`, posts(c.asked)[1])
  await c.ctx.close()
  // Not taken: said, and still there.
  const n = await cardPage('needs')
  n.state({ ...STATES.needs, answer: { ok: false, why: 'moved' } })
  await settled(n.p)
  await n.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).click()
  await n.p.locator('.gc-said').waitFor({ timeout: 4000 })
  ok((await n.p.locator('.gc-said').innerText()).length > 10, `${which}: an answer that isn't taken says why, with the question still there`, await n.p.locator('.gc-said').innerText())
  await n.ctx.close()
})

await part('a long command', async () => {
  const c = await cardPage('long')
  await settled(c.p)
  const yes = c.p.locator('.gc-need.open .btn', { hasText: 'Yes' }), no = c.p.locator('.gc-need.open .btn', { hasText: 'No' })
  ok(await yes.isDisabled() && !(await no.isDisabled()) && await c.p.getByText('Scroll to the end to answer Yes').isVisible(), `${which}: a long command: Yes waits for its end, and says so; No doesn't`)
  await c.p.evaluate(() => { const e = document.querySelector('.gc-about code'); e.scrollTop = e.scrollHeight / 2 })
  await c.p.waitForTimeout(250)
  ok(await yes.isDisabled(), `${which}: halfway isn't the end`)
  // From the keys: into it, down to its end, then on to Yes.
  for (let i = 0; i < 3; i++) await c.p.keyboard.press('ArrowDown') // (its heading, the agent, the command)
  ok(await c.p.evaluate(() => document.activeElement.tagName) === 'CODE', `${which}: the arrows go into it`)
  // (Held a moment, as a finger does: WebKit scrolls for as long as the key is down, and a busy Mac draws nothing between a press and its end.)
  await until(async () => { await c.p.keyboard.press('ArrowDown', { delay: 40 }); return !(await yes.isDisabled()) }, 15000, 30)
  ok(!(await yes.isDisabled()) && !(await c.p.getByText('Scroll to the end to answer Yes').isVisible()), `${which}: read to its end, Yes can be pressed`)
  await yes.click()
  ok(!!(await until(() => posts(c.asked).length === 1, 3000, 50)), `${which}: and is taken`)
  await c.ctx.close()
  const s = await cardPage('push' in STATES ? 'push' : 'needs')
  // (Measured once it's drawn.)
  ok(!!(await until(async () => !(await s.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).isDisabled()), 5000, 50)), `${which}: a short one, all on show, needs no scrolling`)
  await s.ctx.close()
  const x = await cardPage('cut')
  await settled(x.p)
  ok(!(await x.p.locator('.gc-need.open .btn', { hasText: /^Yes$/ }).count()) && await x.p.locator('.gc-need.open .btn', { hasText: 'No' }).count() === 1, `${which}: one that can't be shown whole has no Yes here`)
  await x.p.locator('.gc-need.open .btn', { hasText: 'Open to Read It All' }).click()
  const [to, whom] = (await x.did())[0] || []
  ok(to === 'agent' && whom.paneId === 'p5' && whom.view === 'terminal', `${which}: it opens the agent's own terminal, where all of it can be read`, await x.did())
  await x.ctx.close()
  // On a phone on its side what scrolls is a line or two high: the command has to have been on show.
  const side = await cardPage('needs', { closed: true })
  await side.p.evaluate((m) => window.__card(m), { open: 1, data: dataOf(STATES.needs), room: 250 })
  await side.p.locator('.gcard').waitFor({ timeout: 5000 })
  await settled(side.p)
  const its = () => side.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).isDisabled()
  const hid = await side.p.evaluate(() => { const c = document.querySelector('.gc-about').getBoundingClientRect(), b = document.querySelector('.gc-body').getBoundingClientRect(); return c.bottom > b.bottom })
  const first = await its()
  await side.p.evaluate(() => { const e = document.querySelector('.gc-body'); e.scrollTop = 60 })
  await side.p.waitForTimeout(300)
  await side.p.evaluate(() => { const e = document.querySelector('.gc-body'); e.scrollTop = e.scrollHeight })
  ok(hid && first && !!(await until(async () => !(await its()), 3000, 50)), `${which}: in a card too low for it, Yes waits until the command has been on show, not only its own box`, { hid, first })
  await side.ctx.close()
})

await part('when something moves', async () => {
  const c = await cardPage('needs')
  await settled(c.p)
  const yes = () => c.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).boundingBox()
  const at = await yes()
  await c.p.mouse.move(at.x + 5, at.y + 5)
  const rec = { ...STATES.needs, calls: STATES.recording.calls }
  c.state(rec)
  await c.p.waitForTimeout(2600)
  const kept = await yes()
  ok(Math.abs(kept.y - at.y) < 1 && !(await c.p.locator('.gc-live').count()), `${which}: a recording that starts while the pointer is in the card moves nothing under it`, { at, kept })
  // The pointer away, it comes in and the buttons move down; a click where Yes is now, at once, is nobody's.
  const early = await c.p.evaluate(async () => {
    const card = document.querySelector('.gcard')
    card.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }))
    await new Promise((go) => { const t = setInterval(() => { if (document.querySelector('.gc-live')) { clearInterval(t); go() } }, 5) })
    const b = [...document.querySelectorAll('.gc-need.open .btn')].find((x) => /Yes/.test(x.innerText)), r = b.getBoundingClientRect()
    b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    return { y: r.top }
  })
  await c.p.waitForTimeout(100)
  ok(early.y > at.y + 20 && !posts(c.asked).length, `${which}: once it has moved the buttons, a click at once answers nothing`, { early, at, posts: posts(c.asked) })
  await settled(c.p)
  await c.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).click()
  ok(!!(await until(() => posts(c.asked).length === 1, 3000, 50)), `${which}: and one a moment later is taken`)
  await c.ctx.close()
})

const words = (c) => c.p.locator('.gcard').innerText()
await part("what it couldn't find out", async () => {
  // Nothing known, and it can't be had.
  const c = await cardPage('quiet', { closed: true })
  c.state({ ...STATES.quiet, down: ['/needs-you'] })
  await c.p.evaluate((m) => window.__card(m), { open: 1, data: { ...dataOf(STATES.quiet), needs: null }, room: 720 })
  await c.p.getByText("Couldn't check what needs you").waitFor({ timeout: 5000 })
  const said = await words(c), label = await c.p.locator('.gcard').getAttribute('aria-label')
  ok(!/Nothing needs you/.test(said) && /Couldn't check what needs you/.test(label), `${which}: what needs you couldn't be looked at: said, never "Nothing needs you", to a screen reader too`, { said, label })
  await shot(c.p, `${which}-smart-card-unsure`)
  c.state('needs')
  await c.p.getByRole('button', { name: 'Try Again' }).click()
  ok(!!(await until(async () => /Release notes/.test(await words(c)), 2500, 50)), `${which}: Try Again looks again`)
  await c.ctx.close()
})

await part('Bridge AI gone while the card is open', async () => {
  // Said, and the recording's time doesn't go on by itself.
  const r = await cardPage('recording')
  await settled(r.p)
  r.state({ ...STATES.recording, down: true })
  await r.p.getByText("Couldn't check again").waitFor({ timeout: 20000 })
  const t0 = await r.p.locator('.gc-live .num').innerText()
  await r.p.waitForTimeout(2300)
  ok(/was at 12:3/.test(t0) && t0 === await r.p.locator('.gc-live .num').innerText() && !/Nothing needs you/.test(await words(r)), `${which}: Bridge AI gone while it's open: what's shown is from a while ago, and the time has stopped`, [t0, await words(r)])
  await shot(r.p, `${which}-smart-card-not-answering`)
  await r.ctx.close()
})

await part('a pause', async () => {
  // Paused, then on again: the pause isn't counted.
  const z = await cardPage('recording')
  const paused = { ...STATES.recording, calls: { ...STATES.recording.calls, recording: { ...STATES.recording.calls.recording, status: 'paused' } } }
  z.state(paused)
  await z.p.getByText('Paused at 12:34').waitFor({ timeout: 5000 })
  await z.p.waitForTimeout(3000)
  z.state('recording')
  await z.p.locator('.gc-live .num', { hasText: 'Recording' }).waitFor({ timeout: 5000 })
  ok(/12:3[45]/.test(await z.p.locator('.gc-live .num').innerText()), `${which}: a pause isn't counted in the time`, await z.p.locator('.gc-live .num').innerText())
  await z.ctx.close()
})

await part('an answer refused after the card closed', async () => {
  // Told to the app, and there the next time.
  const l = await cardPage('needs')
  l.state({ ...STATES.needs, wait: 1200, answer: { ok: false, why: 'changed', what: 'another question' } })
  await settled(l.p)
  await l.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).click()
  await l.p.evaluate(() => window.__card({ open: 0 }))
  const lost = await until(async () => (await l.did()).find((x) => x[0] === 'lost'), 5000, 50)
  ok(lost?.[1].paneId === 'p1' && lost[1].moved === true && /has changed since/.test(lost[1].why), `${which}: an answer refused after the card closed is told to the app, with why`, lost)
  // (It asks something else by now.)
  l.state({ ...STATES.needs, needs: { ...STATES.needs.needs, items: STATES.needs.needs.items.map((i) => (i.paneId === 'p1' ? { ...i, qid: 'q1b', whole: 'git push --tags', about: 'git push --tags' } : i)) } })
  await l.open(2)
  await l.p.locator('.gc-need.open', { hasText: 'git push --tags' }).waitFor({ timeout: 5000 })
  ok(/It has changed since. This is what it asks now./.test(await l.p.locator('.gc-need.open').innerText()) && !(await l.p.locator('.gc-said').count()), `${which}: and said with that agent when the card opens again, over what it asks by then, not as a mistake`, await l.p.locator('.gc-need.open').innerText())
  await l.ctx.close()
})

// ---------- answered somewhere else ----------
const NEW = { ...NEEDS.push, id: 'p1@5', seq: 5, qid: 'q9', about: 'npm run build', whole: 'npm run build' }
const less = (...ids) => ({ ...STATES.needs, needs: { ...STATES.needs.needs, items: STATES.needs.needs.items.filter((i) => !ids.includes(i.paneId)) } })
const plus = (S, ...items) => ({ ...S, needs: { ...S.needs, items: [...items, ...S.needs.items] } })
const heads = async (c) => (await c.p.locator('.gc-needs h3').innerText()).replace(/\s+/g, ' ')
await part('answered somewhere else, the pointer in the card', async () => {
  const c = await cardPage('needs')
  await settled(c.p)
  const btn = (name) => c.p.locator('.gc-need', { hasText: 'Release notes' }).locator('.btn', { hasText: name })
  const at = await btn('Yes').boundingBox(), under = await c.p.locator('.gc-need', { hasText: 'Website copy' }).boundingBox()
  await c.p.mouse.move(at.x + 5, at.y + 5)
  const t0 = Date.now()
  c.state(less('p1'))
  await c.p.getByText('No longer needs you').waitFor({ timeout: 6000 })
  const took = Date.now() - t0
  ok(!(await btn('Yes').count()) && !(await btn('No').count()) && took < 5000, `${which}: answered somewhere else, a question loses its Yes and No though the pointer is on them, and says it needs you no longer`, { took })
  ok(await heads(c) === 'Needs You 2' && /^2 need you/.test(await c.p.locator('.gc-needs').getAttribute('aria-label')), `${which}: and the number leaves it out at once`, await heads(c))
  const now = await c.p.locator('.gc-need', { hasText: 'Website copy' }).boundingBox()
  ok(Math.abs(now.y - under.y) < 1, `${which}: nothing under it moves`, { under, now })
  await c.p.mouse.down(); await c.p.mouse.up()
  await c.p.waitForTimeout(300)
  ok(!posts(c.asked).length, `${which}: a click where Yes was answers nothing`, posts(c.asked))
  ok(!(await c.p.locator('.gc-said').count()), `${which}: none of it in red`)
  await shot(c.p, `${which}-smart-card-answered-elsewhere`)
  // (Past the moment after that click, in which all shows.)
  await c.p.waitForTimeout(2700)
  await c.p.mouse.move(at.x + 8, at.y + 8)
  c.state(plus(less('p1'), { ...NEW, paneId: 'p7', id: 'p7@1', agent: { title: 'Price list', kind: 'claude' } }))
  const more = c.p.getByRole('button', { name: 'Show 1 new' })
  await more.waitFor({ timeout: 6000 })
  ok(await heads(c) === 'Needs You 3 Show 1 new' && !(await c.p.locator('.gc-need', { hasText: 'Price list' }).count()), `${which}: a new one is counted at once and waits to be shown while the pointer is in the card`, await heads(c))
  await shot(c.p, `${which}-smart-card-new-held`)
  await more.click()
  await c.p.locator('.gc-need', { hasText: 'Price list' }).waitFor({ timeout: 3000 })
  ok(!(await more.count()), `${which}: one press shows it`)
  await c.ctx.close()

  const o = await cardPage('push')
  await settled(o.p)
  const its = await o.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).boundingBox()
  await o.p.mouse.move(its.x + 5, its.y + 5)
  o.state({ ...STATES.push, needs: needsOf() })
  await o.p.getByText('No longer needs you').waitFor({ timeout: 6000 })
  await o.p.waitForTimeout(3200)
  ok(await o.p.getByText('No longer needs you').isVisible() && await heads(o) === 'Needs You', `${which}: the only one: its place stays while the pointer does, and no number`, await heads(o))
  await shot(o.p, `${which}-smart-card-answered-last`)
  await o.p.mouse.move(1, 1)
  await o.p.evaluate(() => document.querySelector('.gcard').dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })))
  await o.p.locator('.gc-calm', { hasText: 'Nothing needs you' }).waitFor({ timeout: 3000 })
  ok(!(await o.p.locator('.gc-need').count()), `${which}: the pointer away, it closes`)
  await o.ctx.close()
})

await part('answered somewhere else, the pointer elsewhere', async () => {
  const c = await cardPage('needs')
  await settled(c.p)
  c.state(less('p1'))
  await c.p.getByText('No longer needs you').waitFor({ timeout: 6000 })
  ok(await heads(c) === 'Needs You 2', `${which}: with no pointer in the card it's said the same`)
  ok(!!(await until(async () => !(await c.p.getByText('No longer needs you').count()) && await c.p.locator('.gc-need.open', { hasText: 'Invoice import' }).count(), 4500, 50)), `${which}: and closes by itself after a moment, the next one open`)
  await c.ctx.close()
})

await part('an answer to what was answered already', async () => {
  // On another computer: said as that, and that computer asked again at once.
  const c = await cardPage('needs')
  await settled(c.p)
  await c.p.locator('button.gc-need', { hasText: 'Invoice import' }).click()
  await settled(c.p)
  c.state({ ...less('p2'), answer: { ok: false, why: 'changed', what: 'working' } })
  await c.p.locator('.gc-need.open .btn', { hasText: "Each customer's" }).click()
  await c.p.getByText('Already answered').waitFor({ timeout: 4000 })
  ok(!(await c.p.locator('.gc-said').count()) && !(await c.p.locator('[role=alert]').count()), `${which}: an answer to what was answered already says so, not in red`)
  await shot(c.p, `${which}-smart-card-already`)
  ok(!!(await until(() => c.asked.some(([m, u, , q]) => m === 'GET' && u === '/api/needs-you' && q === '?fresh=m1'), 3000, 50)), `${which}: and asks that computer again at once`, c.asked.filter(([, u]) => u === '/api/needs-you').map((x) => x[3]))
  await c.ctx.close()
  // Its agent asks something else: that, with why it's there.
  const n = await cardPage('needs')
  await settled(n.p)
  n.state({ ...plus(less('p1'), NEW), answer: { ok: false, why: 'changed', what: 'another wait' } })
  await n.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).click()
  await n.p.locator('.gc-need.open', { hasText: 'npm run build' }).waitFor({ timeout: 4000 })
  ok(/It has changed since. This is what it asks now./.test(await n.p.locator('.gc-need.open').innerText()) && !(await n.p.locator('.gc-said').count()) && await n.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).count() === 1, `${which}: with something new asked, that's shown at once, and why`, await n.p.locator('.gc-need.open').innerText())
  await shot(n.p, `${which}-smart-card-changed`)
  await n.ctx.close()
  // The very same is still asked, as its computer says now: it's back, with its answers.
  const s = await cardPage('push')
  await settled(s.p)
  s.state({ ...STATES.push, answer: { ok: false, why: 'changed', what: 'another question' } })
  await s.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).click()
  await until(() => posts(s.asked).length === 1, 3000, 50)
  await s.p.waitForTimeout(400)
  ok(!!(await until(async () => await s.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).count() === 1, 3000, 50)) && await heads(s) === 'Needs You 1' && !(await s.p.getByText('It has changed since').count()), `${which}: still asked after all, it's there to answer again, never left out`, await heads(s))
  await s.ctx.close()
  // What really went wrong stays, in red, with the question.
  const f = await cardPage('push')
  await settled(f.p)
  f.state({ ...STATES.push, answer: { ok: false, why: 'not-taken' } })
  await f.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).click()
  await f.p.locator('.gc-said').waitFor({ timeout: 4000 })
  await f.p.waitForTimeout(3500)
  ok(/didn't take/.test(await f.p.locator('.gc-said').innerText()) && await f.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).count() === 1, `${which}: an answer that didn't take is still said in red, and stays`)
  await shot(f.p, `${which}-smart-card-not-taken`)
  await f.ctx.close()
})

// An answer's button isn't taken for a moment after it comes or moves (a press then was meant for what was
// there before): it doesn't look ready either, and is taken as soon as it does.
await part('pressed too soon', async () => {
  // Yes comes on a card that's open, and is clicked in its page once it has been there each of these ms (the
  // second and later ones as the browser counts a double click's). frames: how long it has been where it is, and
  // how it looks, at each. Again, on a Mac too busy to click when it's meant to.
  const come = async (at) => {
    for (let left = 6; ; left--) {
      const c = await cardPage('push', { closed: true })
      c.state({ ...STATES.push, needs: needsOf() })
      await c.open()
      await settled(c.p)
      await c.p.evaluate((at) => {
        const w = window.__yes = { frames: [], ages: [] }
        let y = null, since = 0
        const f = () => {
          const e = [...document.querySelectorAll('.gc-need.open .btn')].find((x) => x.textContent === 'Yes'), n = performance.now()
          if (e) {
            const top = e.getBoundingClientRect().top
            if (y === null || Math.abs(top - y) > 1) { y = top; since = n }
            w.frames.push([Math.round(n - since), +getComputedStyle(e).opacity])
            if (w.ages.length < at.length && n - since >= at[w.ages.length]) { w.ages.push(Math.round(n - since)); e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: w.ages.length })) }
          }
          requestAnimationFrame(f)
        }
        f()
      }, at)
      c.state(STATES.push)
      const ages = await until(() => c.p.evaluate((n) => window.__yes.ages.length === n && window.__yes.ages, at.length), 15000, 50)
      if (left <= 1 || ages?.every((x, i) => x < at[i] + 90)) return { ...c, ages, frames: () => c.p.evaluate(() => window.__yes.frames) }
      await c.ctx.close()
    }
  }
  const c = await come([60])
  await c.p.waitForTimeout(900)
  const frames = await c.frames()
  ok(!posts(c.asked).length, `${which}: a click on a Yes that has only just come isn't taken`, { ages: c.ages, sent: posts(c.asked) })
  ok(frames.some(([n]) => n < 400) && frames.every(([n, o]) => n >= 400 || o < 0.6) && frames.at(-1)[1] === 1, `${which}: and it never looks ready before it is`, frames.filter(([n, o], i) => i < 3 || (n < 400 && o >= 0.6)).slice(0, 8))
  await c.p.locator('.gc-need.open .btn', { hasText: 'Yes' }).click()
  ok(!!(await until(() => posts(c.asked).length === 1, 3000, 50)), `${which}: once it does, it's taken`, posts(c.asked))
  await c.ctx.close()
  const d = await come([60, 200])
  await d.p.waitForTimeout(700)
  ok(!posts(d.asked).length, `${which}: nor is a double click's second`, { ages: d.ages, sent: posts(d.asked) })
  await d.ctx.close()
  // Pressed again, as one is that seems not to have heard, before the browser counts from one again.
  const m = await come([60, 300, 650])
  await m.p.waitForTimeout(700)
  ok(posts(m.asked).length === 1, `${which}: pressed again once it's ready, it's taken, once`, { ages: m.ages, sent: posts(m.asked) })
  await m.ctx.close()
})

await part('blank lines in what a Yes is for', async () => {
  const of = (whole) => ({ ...STATES.push, needs: needsOf({ ...NEEDS.push, about: 'git push', whole }) })
  const yes = (c) => c.p.locator('.gc-need.open .btn', { hasText: 'Yes' })
  const show = async (whole) => {
    const c = await cardPage('push', { closed: true })
    c.state(of(whole))
    await c.open()
    await settled(c.p)
    return c
  }
  const tail = `\ngit push origin release-notes${'\n   '.repeat(14)}\n`
  const c = await show(tail)
  const tall = await c.p.locator('.gc-about code').evaluate((e) => [e.clientHeight, e.scrollHeight])
  ok(!(await yes(c).isDisabled()) && tall[0] < 24 && tall[1] <= tall[0] + 1, `${which}: blank lines round a command aren't drawn, nor something left to read`, tall)
  await shot(c.p, `${which}-smart-card-blank-ends`)
  await yes(c).click()
  await until(() => posts(c.asked).length === 1, 3000, 50)
  ok(posts(c.asked)[0]?.[2].shown === tail, `${which}: the answer still says exactly what came, for its computer to check`, posts(c.asked)[0]?.[2])
  await c.ctx.close()
  // Something real after many of them is still to be read.
  const h = await show(`npm test${'\n'.repeat(16)}rm -rf build`)
  ok(await yes(h).isDisabled() && await h.p.getByText('More under the empty lines. Scroll to the end to answer Yes').isVisible(), `${which}: a command under many empty lines: Yes waits for it, and it says there's more`)
  await shot(h.p, `${which}-smart-card-blank-within`)
  await h.p.evaluate(() => { const e = document.querySelector('.gc-about code'); e.scrollTop = e.scrollHeight / 2 - 40 })
  await h.p.waitForTimeout(300)
  ok(await yes(h).isDisabled(), `${which}: among the empty lines isn't its end`)
  await h.p.evaluate(() => { const e = document.querySelector('.gc-about code'); e.scrollTop = e.scrollHeight })
  ok(!!(await until(async () => !(await yes(h).isDisabled()), 3000, 50)) && await h.p.locator('.gc-about code').innerText().then((x) => /rm -rf build$/.test(x)), `${which}: read to its end, it can be answered`)
  await h.ctx.close()
  const n = await show(' \n\n ')
  ok(!(await yes(n).count()) && await n.p.locator('.gc-need.open .btn', { hasText: 'No' }).count() === 1, `${which}: nothing but blank lines is no command: no Yes`)
  await n.ctx.close()
  // A character that doesn't show isn't a blank line: it's what it is, and never a Yes.
  const z = await show('npm test\n\u200b\u2800\n')
  ok(!(await yes(z).count()), `${which}: a line of characters that don't show isn't left out as a blank one: no Yes`)
  await z.ctx.close()
})

await part('from the keys', async () => {
  const c = await cardPage('quiet')
  const at = () => c.p.evaluate(() => (document.activeElement.getAttribute('aria-label') || document.activeElement.innerText || document.activeElement.className).trim())
  const seen = []
  for (let i = 0; i < 4; i++) { await c.p.keyboard.press('ArrowDown'); seen.push(await at()) }
  ok((/Design review/.test(seen[0]) && seen[1] === 'Ask your Chief of Staff' && seen[2] === 'Talk to Chief of Staff' && seen[3] === 'New Agent'), `${which}: the arrows go down through it, in its order`, seen)
  await c.p.keyboard.press('ArrowRight'); const right = await at()
  await c.p.keyboard.press('End'); const end = await at()
  ok(right === 'Start Recording' && end === 'More', `${which}: along a row, and to its end`, { right, end })
  await c.p.keyboard.press('Enter')
  ok(await c.p.locator('.gc-pop [role=menu]').isVisible() && (await at()) === 'Join Design review', `${which}: Enter opens the menu at its first item`)
  await c.p.keyboard.press('Escape')
  ok(!(await c.p.locator('.gc-pop [role=menu]').count()) && (await at()) === 'More' && !(await c.all()).some((x) => x[0] === 'close'), `${which}: Esc closes the menu, not the card`)
  await c.p.keyboard.press('Home')
  await c.p.keyboard.press('Enter')
  ok(JSON.stringify((await c.did()).at(-1)) === JSON.stringify(['event', { id: NEXT.id }]), `${which}: Enter on the meeting opens it in the calendar`, await c.did())
  // What a screen reader is told.
  const names = await c.p.evaluate(() => ({ card: document.querySelector('.gcard').getAttribute('aria-label'), role: document.querySelector('.gcard').getAttribute('role'), nameless: [...document.querySelectorAll('.gcard button, .gcard input')].filter((e) => !(e.getAttribute('aria-label') || e.innerText || '').trim()).length }))
  ok(names.role === 'dialog' && names.card === 'Bridge AI, Nothing needs you' && names.nameless === 0, `${which}: it says what it has as it opens, and every control has a name`, names)
  await c.ctx.close()
  const d = await cardPage('busy')
  ok((await d.p.locator('.gcard').getAttribute('aria-label')) === 'Bridge AI, 5 need you, 7 working', `${which}: on a busy day too`, await d.p.locator('.gcard').getAttribute('aria-label'))
  await d.ctx.close()
})

await part('what each part does', async () => {
  const c = await cardPage('meeting')
  const p = c.p
  await p.getByRole('button', { name: 'Join' }).click()
  await p.getByRole('button', { name: 'Take Notes' }).click()
  await p.locator('.gc-row').first().click()
  await p.getByRole('button', { name: 'New Agent' }).click()
  await p.getByRole('button', { name: 'Start Recording' }).click()
  await p.getByRole('button', { name: 'Screenshot' }).click()
  await p.getByRole('button', { name: 'Talk to Chief of Staff' }).click()
  await p.getByLabel('Ask your Chief of Staff').fill('What is left before the release?')
  await p.keyboard.press('Enter')
  await p.getByRole('button', { name: 'Pass It' }).click()
  await p.getByRole('menuitem', { name: 'Send What I Copied to My phone' }).click()
  await p.getByRole('switch', { name: 'Focus' }).click()
  await p.getByRole('button', { name: 'Open Bridge AI' }).click()
  const did = await c.did()
  ok(did.map((x) => x[0]).join() === 'join,takeNotes,agent,newAgent,record,shot,talk,ask,pass,focus,showApp', `${which}: each asks the app for one thing, by name`, did)
  ok(did[0][1].id === ON.id && !did[0][1].join && did[2][1].paneId === 'w1' && did[7][1].text === 'What is left before the release?' && did[8][1].id === 'd1' && did[9][1].on === true, `${which}: with what it's about (a meeting by its id, never a link)`, did)
  ok(await p.getByRole('switch').getAttribute('aria-checked') === 'true', `${which}: Focus shows as switched at once`)
  // What was passed today: a tick for what has gone, and each that hasn't says so, as the menu has them.
  {
    const it = (id, state, name, at = Date.now()) => ({ id, state, kind: 'file', name, fromYou: true, to: { name: 'My phone' }, at })
    const items = [it('p1', 'failed', 'Contract.pdf'), it('p2', 'waiting', 'Photo.png'), it('p3', 'delivered', 'Notes.txt'), it('p4', 'delivered', 'Old.txt', Date.now() - 2 * 864e5)]
    const v = await cardPage('quiet', { closed: true })
    v.state({ ...STATES.quiet, passit: { ...STATES.quiet.passit, items } })
    await v.open()
    await v.p.getByRole('button', { name: 'Pass It' }).click()
    await v.p.getByRole('menuitem', { name: /Contract/ }).waitFor({ timeout: 8000 }).catch(() => {})
    const rows = async () => v.p.getByRole('menuitem').evaluateAll((l) => l.filter((e) => /\.(pdf|png|txt)/.test(e.innerText)).map((e) => [e.innerText.trim(), e.querySelector('svg')?.innerHTML]))
    const got = await rows(), tick = got.find(([l]) => /Notes/.test(l))?.[1]
    ok(got.map(([l]) => l).join('; ') === 'Contract.pdf (to My phone) · Not passed; Photo.png (to My phone) · Waiting; Notes.txt (to My phone)' && tick && got.filter(([, i]) => i === tick).length === 1, `${which}: Passed Today: one that wasn't passed and one that waits say so, without a tick, and nothing from another day`, got.map(([l]) => l))
    await v.ctx.close()
  }
  ok(!posts(c.asked).length, `${which}: and nothing goes to the server from the card itself`, posts(c.asked))
  await c.ctx.close()

  const r = await cardPage('recording')
  const t0 = await r.p.locator('.gc-live .num').innerText()
  await r.p.getByRole('button', { name: 'Pause' }).click()
  await r.p.getByRole('button', { name: 'Stop', exact: true }).click()
  await press(r.p.getByRole('button', { name: 'Stop Recording' }))
  ok(/^Recording, 12:3/.test(t0) && JSON.stringify(await r.did()) === JSON.stringify([['meeting', { op: 'pause', id: 'r1' }], ['stop', { id: 'r1' }], ['stop', { id: 'r1' }]]) && !(await r.p.getByRole('button', { name: 'Start Recording' }).count()), `${which}: recording: its time, Pause and Stop first, and Stop Recording where Start Recording was, which does the same`, { t0, did: await r.did() })
  await r.p.waitForFunction((t) => document.querySelector('.gc-live .num').innerText !== t, t0, { timeout: 4000 })
  await r.ctx.close()

  const k = await cardPage('call')
  await k.p.getByRole('button', { name: 'Not This One' }).click()
  ok((await k.did())[0][0] === 'dismiss' && !!(await until(async () => !(await k.p.getByText('Zoom call started').count()), 2000, 50)), `${which}: a call: Not This One takes it off at once`)
  await k.ctx.close()

  const ov = await cardPage('over')
  await ov.p.getByRole('button', { name: 'Keep Recording' }).click()
  ok(JSON.stringify((await ov.did())[0]) === JSON.stringify(['meeting', { op: 'keep', id: 'r1' }]), `${which}: a call that ended: Keep Recording or Stop`)
  await ov.ctx.close()

  const s = await cardPage('quiet', { shot: { allow: true } })
  ok(!(await s.p.locator('.gc-note').count()) && !(await s.did()).length, `${which}: nothing said of screen access as it opens`)
  await s.p.getByRole('button', { name: 'Screenshot' }).click()
  await s.p.locator('.gc-note').waitFor({ timeout: 3000 })
  const words = await s.p.locator('.gc-note p').innerText()
  await s.p.getByRole('button', { name: 'Allow…' }).click()
  ok(/allow Bridge AI under Screen Recording/.test(words) && (await s.did()).map((x) => x[0]).join() === 'shot,allowShot', `${which}: pressed with screen access not given: said plainly, with Allow`, words)
  await s.ctx.close()

  const f = await cardPage('first')
  const said = await f.p.locator('.gcard').innerText()
  await f.p.getByRole('button', { name: 'Choose an Agent' }).click()
  ok(/^Set up your first agent/.test(said.trim()) && /Start Recording\s+Screenshot\s+Pass It/.test(said) && /Focus/.test(said) && !/New Agent|Talk/.test(said) && (await f.did())[0][0] === 'newAgent', `${which}: the first day: setting up an agent first, and under it what needs none; not New Agent or the box, which would lead to the same setup`, said)
  await f.ctx.close()

  // Start Recording's place is the same whatever is going on: it turns to Stop Recording there, and a
  // click meant for Start, just as it did, stops nothing.
  for (const s of ['quiet', 'first']) {
    const v = await cardPage(s)
    const at = async (name) => { const x = await v.p.getByRole('button', { name }).boundingBox().catch(() => null); return x && [Math.round(x.x), Math.round(x.width)] }
    const start = await at('Start Recording')
    v.state({ ...STATES[s], calls: { ...STATES[s].calls, recording: STATES.recording.calls.recording } })
    const early = await v.p.evaluate(async () => { for (let i = 0; i < 1500; i++) { const e = [...document.querySelectorAll('.gc-quick button')].find((x) => /Stop Recording/.test(x.innerText)); if (e) { e.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); return true } await new Promise((go) => setTimeout(go, 5)) } return false })
    const stop = await at('Stop Recording')
    const label = await v.p.locator('.gc-q-rec > span:last-child').evaluate((e) => e.scrollWidth <= e.clientWidth)
    ok(early && start && JSON.stringify(start) === JSON.stringify(stop) && label && !(await v.did()).length, `${which}: ${s}: Stop Recording comes in Start Recording's place, all its words shown, and a click meant for Start stops nothing`, { early, start, stop, label, did: await v.did() })
    // And the other way: it ends just as Stop is pressed.
    v.state(STATES[s])
    const late = await v.p.evaluate(async () => { for (let i = 0; i < 1500; i++) { const e = [...document.querySelectorAll('.gc-quick button')].find((x) => /Start Recording/.test(x.innerText)); if (e) { e.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); return true } await new Promise((go) => setTimeout(go, 5)) } return false })
    await sleep(300)
    const none = await v.did()
    await sleep(400)
    await v.p.getByRole('button', { name: 'Start Recording' }).click()
    ok(late && !none.length && (await v.did()).length === 1, `${which}: ${s}: a click meant for Stop, just as the recording ended, starts nothing; one after it does`, { late, none, did: await v.did() })
    await v.ctx.close()
  }
})

// ---------- everything the plain menu has ----------
// The menu (desktop/menubar.js template) as it is in each state, and where each of its items is in the
// card: on it, under ⋯, or under Pass It. An item with no line here fails, so nothing new in the menu is
// left out of the card. Pressed, both ask the app for the same thing (SAME), but where the card answers in
// place or goes further than the menu. c: the card's locator; x: the item's own (title: its meeting's).
const MORE = 'More', PASS = 'Pass It'
const btn = (name) => (c) => c.getByRole('button', { name, exact: true })
const under = (menu, name) => Object.assign((c, x) => c.getByRole('menuitem', { name: typeof name === 'function' ? name(x) : name, exact: true }), { menu })
const live = (sel) => (c) => c.locator(`.gc-live ${sel}`)
const either = (a, b) => Object.assign((c, x) => (x.near ? a : b)(c, x), { menu: (x) => (x.near ? null : b.menu) })
const NONE = (why) => Object.assign(() => null, { why })
const PLACES = [
  // The meeting recorded, and a call that started.
  [/^(Recording|Paused): /, live('.gc-two > b')], [/call ended$|^Its time is up|^Nobody has said/, live('.num')],
  ['Keep recording', btn('Keep Recording'), 'same'], ['Pause', either(btn('Pause'), under(MORE, 'Pause Recording')), 'same'], ['Resume', btn('Resume'), 'same'],
  ['Stop', (c, x) => (x.job ? c.getByRole('button', { name: /^Stop PDF to Text/ }) : c.locator('.gc-stop')), 'same'],
  ['Stop recording', btn('Stop Recording'), 'same'], ['Start recording', btn('Start Recording'), 'same'],
  ['Open the meeting', live('button.gc-two'), 'same'], ['All meetings', under(MORE, 'All Meetings'), 'same'],
  ['Show the card', under(MORE, 'Show the Floating Card'), 'same'], ['Up here while you share your screen', NONE("why the meeting isn't on the floating card: the card has the meeting itself, and the way back")],
  [/ started$/, (c) => c.locator('section[aria-label="A call started"] b')], ['Notes and sound', (c) => c.locator('section[aria-label="A call started"]').getByRole('button', { name: 'Take Notes' }), 'same'],
  ['Notes, sound and screen', under(MORE, 'Take Notes With the Screen'), 'same'], ['Not this one', btn('Not This One'), 'same'], [/^Starting notes/, (c) => c.getByText('Starting notes…')],
  // A tool's job.
  [/: (\d+%|working…)$/, (c) => c.locator('.gc-row b', { hasText: 'PDF to Text' })], [/ more running$/, (c) => c.locator('.gc-sec[aria-label="Working"] .gc-more')],
  [/^(Keeping this computer awake|Keeps going)/, (c, x) => c.locator(`.gc-row[title="${x.label}"]`)], ['Open Tools', (c) => c.locator('.gc-row:has(.gc-bar) button.gc-two'), 'same'],
  // The meetings on now and next: on the card with its buttons once it's on or soon, else in ⋯.
  ['No meetings coming up', NONE('the card has no row for what there is none of')],
  [/^(Now|Next): /, (c, x) => (x.near || x.first ? c.locator('.gc-meet b', { hasText: x.title }) : c.getByRole('menuitem', { name: new RegExp(x.title) }).first())],
  ['Join', either(btn('Join'), under(MORE, (x) => `Join ${x.title}`)), 'same'], ['Take notes', either(btn('Take Notes'), under(MORE, (x) => `Take Notes for ${x.title}`)), 'same'],
  ["Your calendar isn't connected", under(MORE, 'Connect Your Calendar…')], ['Connect your calendar…', under(MORE, 'Connect Your Calendar…'), 'same'],
  ["Couldn't read your calendar", (c) => c.locator('.gc-out')], ['Open the calendar', (c) => c.locator('.gc-out'), 'same'],
  // What needs you.
  ['Looking at what needs you…', (c) => c.getByText('Checking what needs you…')], ["Couldn't see what needs you", (c) => c.getByText("Couldn't check what needs you")], ['Open Needs You', under(MORE, 'Open Needs You'), 'same'],
  // (With something else to say, the card says that, and has no line for nothing.)
  ['Nothing needs you', (c, x) => (x.first1 ? c.locator('.gc-first') : x.on ? c.locator('.gc-live, .gc-meet[aria-label="A call started"]') : c.locator('.gc-calm', { hasText: 'Nothing needs you' }))], [/^\d+ needs? you$/, (c) => c.locator('.gc-needs .gc-head'), null],
  [/ more in Needs You$/, (c) => c.locator('.gc-needs .gc-more').first(), 'same'], [/ to review$/, (c) => c.getByRole('button', { name: /to review$/ }), 'same'],
  ['Focus', (c) => c.getByRole('switch', { name: 'Focus' }), 'same'],
  // Pass It, and what was passed.
  ['Pass to Your Devices', btn('Pass It')], [/^(Send What I Copied|Pass) to /, under(PASS, (x) => x.label), 'same'], ['Passed Today', Object.assign((c) => c.locator('.gc-menu-head', { hasText: 'Passed Today' }), { menu: PASS })], ['passed', under(PASS, (x) => new RegExp(`^${x.label.split('  (')[0].replace(/\W/g, '\\$&')} \\((?:to|from) `)), 'same'],
  // The rest.
  ['Ask Chief of Staff…', (c, x) => (x.first1 ? btn('Choose an Agent')(c) : c.getByLabel('Ask your Chief of Staff'))], ['Open Bridge AI', btn('Open Bridge AI'), 'same'],
  ['Show in Dock', under(MORE, 'Show in Dock'), 'same'], ['Hide from the menu bar…', under(MORE, 'Hide from the Menu Bar…'), 'same'], ['Quit Bridge AI', under(MORE, 'Quit Bridge AI'), 'same'],
]
// On a phone: what's about the computer's own window, menu bar and Dock isn't there (null), a call that
// starts has its own card over the page (CallPrompt), All Meetings is its tab, and Pass It opens its page.
const PHONE = [[/^(Show the card|Open Bridge AI|Show in Dock|Hide from the menu bar…|Quit Bridge AI|Notes and sound|Notes, sound and screen|Not this one)$| call started$/, null],
  ['All meetings', (c) => c.page().locator('.tabbar button', { hasText: 'Meetings' })], [/^(Send What I Copied|Pass) to |^Passed Today$/, btn('Pass It')], ['passed', btn('Pass It')]]
const onPhone = (x) => PHONE.find(([l]) => (typeof l === 'string' ? l === (x.kind || x.label) : !x.kind && l.test(x.label)))
const placeOf = (label, kind) => PLACES.find(([l]) => (typeof l === 'string' ? l === (kind || label) : !kind && l.test(label)))
const RECENT = [{ id: 'i1', kind: 'file', name: 'Contract.pdf', fromYou: true, to: { name: 'My phone' } }, { id: 'i2', kind: 'text', preview: 'The room is 4B', from: { name: 'Office mini' } }, { id: 'i3', kind: 'image', name: 'Photo.png', state: 'failed', at: Date.now(), fromYou: true, to: { name: 'My phone' } }]
const MENUS = (() => {
  const of = (S, o = {}) => ({ S: { ...S, passit: { ...S.passit, items: RECENT } }, ...o })
  const calls = (S, c) => ({ ...S, calls: { ...S.calls, ...c } })
  return {
    quiet: of(STATES.quiet), working: of({ ...STATES.working, jobs: { ...STATES.busy.jobs, awake: true } }), needs: of(calls(STATES.needs, { mac: { dockHidden: true } })), busy: of(STATES.busy), meeting: of(STATES.meeting),
    recording: of(STATES.recording, { bar: true }), 'recording, on its floating card': of(STATES.recording), paused: of(STATES.paused, { bar: true }), 'call ended': of(STATES.over, { bar: true }), call: of(STATES.call, { bar: true }),
    'first day': of({ ...STATES.first, passit: STATES.quiet.passit }), 'first day, recording': of({ ...STATES.first, passit: STATES.quiet.passit, calls: { ...STATES.first.calls, recording: STATES.recording.calls.recording } }, { bar: true }),
    'no calendar': of(calls(STATES.quiet, { calendar: 'setup', next: [] })), 'calendar not read': of(STATES.calendar), Focus: of(calls(STATES.needs, { focus: true })), "Bridge AI can't be reached": of({ ...STATES.quiet, down: ['/needs-you'] }, { lost: true }),
  }
})()
// The app's side of it (menubar.js), with what it was asked to do kept: its menu, and what the card asks.
async function appOf({ S, bar = false, lost = false }) {
  const { EventEmitter } = await import('node:events')
  const bars = require(path.join(ROOT, 'desktop', 'menubar.js'))
  const log = [], say = (...a) => { log.push(JSON.stringify(a)) }
  class Tray extends EventEmitter { setImage() {} setTitle() {} setToolTip() {} setIgnoreDoubleClickEvents() {} getBounds() { return { x: 0, y: 0, width: 20, height: 20 } } popUpContextMenu() {} destroy() {} }
  const img = () => ({ setTemplateImage() {} })
  const app = bars.create({
    Tray, Menu: { buildFromTemplate: () => new EventEmitter() }, nativeImage: { createFromPath: img, createEmpty: img }, platform: 'darwin', card: { warm: () => true, toggle() {}, close() {}, aside: async () => {}, tidy() {} },
    api: async (u, o) => { if (o?.method) { if (u !== '/counts/add') say(u, o.body ?? null); return {} } if (lost && u === '/needs-you') throw new Error('down'); return { '/needs-you': S.needs, '/agent-map': S.map, '/passit': S.passit, '/agent-kinds': S.kinds }[u] ?? {} },
    tellMain: async (js) => { say(js); return true }, focus: () => import('../../shared/focus.js'), showApp: () => say('showApp'), quit: () => say('quit'), openLink: (u) => say('link', u), showCard: (f) => say('showCard', !!f), ask: async (o) => { say('ask', o.message); return { response: 1 } }, notify() {}, shot: { check: async () => null, take() {}, allow() {} },
  })
  const feed = () => { app.calls(S.calls, { bar }); app.jobs(S.jobs) }
  feed()
  await until(() => app.snapshot().needs || lost, 4000, 20)
  await until(() => app.template().some((i) => /^\d+ needs? you$|^Nothing needs you|^Couldn't see what/.test(i.label || '')), 4000, 20)
  await sleep(50)
  return { menu: () => app.template(), snapshot: () => app.snapshot(), again: feed, do: (what, arg) => app.do(what, arg), log, stop: () => app.stop() }
}
// Each item of that menu with what's needed to find it in the card.
function itemsOf(app, S) {
  return app.menu().filter((i) => i.type !== 'separator').map((i) => {
    const ref = Array.isArray(i.ref) ? i.ref : [i.ref]
    const m = (S.calls.next || []).find((n) => n.id === ref[0] || new RegExp(`^(Now|Next): ${n.title}`).test(i.label))
    const x = { label: i.label, click: i.click, job: ref[0] === 'j1', kind: ref[0] === 'passed' ? 'passed' : ref[0] && NEEDS_IDS.has(ref[0]) ? 'asks' : null, title: m?.title }
    // (The one on the card, with its buttons once it's on or ten minutes away; none while a call has just started.)
    const on = m && meetingOf(S.calls.next, { rec: S.calls.recording, focus: S.calls.focus })
    x.first = !!m && m.id === on?.id && !S.calls.prompt
    x.near = m ? x.first && Date.parse(m.start) - Date.now() < 6e5 : !S.calls.recording?.callEnded
    x.first1 = !S.kinds.length
    x.on = !!(S.calls.recording || S.calls.prompt)
    return x
  })
}
const NEEDS_IDS = new Set(Object.values(NEEDS).map((n) => n.paneId))
const openMenu = async (c, name) => { const b = c.getByRole('button', { name, exact: true }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click() }
await part('everything the menu has', async () => {
  for (const [state, M] of Object.entries(MENUS)) {
    const app = await appOf(M)
    const v = await cardPage('quiet', { closed: true })
    v.state(M.S)
    const reopen = async (n) => { await v.p.evaluate(() => window.__card({ open: 0 })); await v.p.evaluate((m) => window.__card(m), { open: n, data: app.snapshot(), room: 760 }); await v.p.locator('.gcard').waitFor({ timeout: 5000 }); await sleep(120) }
    let n = 0
    await reopen(++n)
    if (M.lost) await v.p.locator('.gc-calm.unsure').waitFor({ timeout: 8000 })
    const c = v.p.locator('.gcard')
    const wrong = []
    const items = itemsOf(app, M.S)
    for (const x of items) {
      const [, place, same] = x.kind === 'asks' ? [null, (c) => c.locator('.gc-needs')] : placeOf(x.label, x.kind) || []
      if (!place) { wrong.push([x.label, 'has no place in the card']); continue }
      if (place.why) continue
      const menu = typeof place.menu === 'function' ? place.menu(x) : place.menu
      if (menu || (/^(Now|Next): /.test(x.label) && !x.first)) await openMenu(c, menu || MORE)
      const at = place(c, x)
      const there = await at.first().waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false)
      if (!there) { wrong.push([x.label, 'is not there']); if (menu) { await v.p.keyboard.press('Escape') } continue }
      if (same && x.click) {
        // The menu's click, then the card's, each with the app as it was.
        app.log.length = 0
        await x.click(); await sleep(30)
        const want = [...app.log]
        app.again(); app.log.length = 0
        const before = (await v.did()).length
        await (x.label === 'Stop recording' ? press(at.first()) : at.first().click()); await sleep(30) // (it takes no click just as it comes)
        for (const [what, arg] of (await v.did()).slice(before)) { if (what !== 'shot') await app.do(what, arg) }
        await sleep(30)
        if (JSON.stringify(want) !== JSON.stringify(app.log) || !want.length) wrong.push([x.label, 'does another thing', want, [...app.log]])
        app.again()
        await reopen(++n)
        if (M.lost) await v.p.locator('.gc-calm.unsure').waitFor({ timeout: 8000 })
      } else if (menu || (/^(Now|Next): /.test(x.label) && !x.first)) await v.p.keyboard.press('Escape')
    }
    ok(items.length > 5 && !wrong.length && !v.errors.length, `${which}: ${state}: each of the menu's ${items.length} items has its place in the card, and does the same there`, { wrong, errors: v.errors })
    await v.ctx.close(); app.stop()
  }
})

// ---------- its window's own rules, with a page of this browser's as Electron's window ----------
await part('the window behind it', async () => {
  const S = STATES.needs
  const ctx = await b.newContext({ viewport: { width: 384, height: 900 } })
  const asked = await answersFor(ctx, () => S)
  const { EventEmitter } = await import('node:events')
  const cards = require(path.join(ROOT, 'desktop', 'card.js')), bars = require(path.join(ROOT, 'desktop', 'menubar.js'))
  const log = { made: 0, shows: 0, hides: 0, fails: 0 }
  const ipc = { said: {}, handles: {}, on(k, f) { this.said[k] = f }, handle(k, f) { this.handles[k] = f } }
  const at = { x: 700, y: 0, width: 32, height: 24 }
  let later = 0, server = true, hidden = false, shared = false, shotNo = null, keep = false
  const did = [], told = [], notes = []
  class Tray extends EventEmitter { constructor(i) { super(); Tray.one = this; this.image = i; this.popped = []; this.set = 0 } setImage(i) { this.image = i } setTitle(t) { this.title = t } setToolTip(t) { this.tip = t } setIgnoreDoubleClickEvents() {} getBounds() { return at } setContextMenu() { this.set++ } popUpContextMenu(m) { this.popped.push(m) } destroy() {} }
  const img = (f) => ({ f: path.basename(f), setTemplateImage() {} })
  // The app's main window, which a Mac would give the keyboard, and bring forward, as the card goes with it.
  const main = { front: false, can: true, isDestroyed: () => false, isVisible: () => true, isFocusable() { return this.can }, setFocusable(v) { this.can = v } }
  let bar = null
  const card = cards.create({
    BrowserWindow: Object.assign(pageWindow(ctx, ipc, log), { getAllWindows: () => [log.win, main], getFocusedWindow: () => (main.front ? main : null) }), platform: 'darwin', preload: 'preload.js', URL_BASE: kit.url,
    screen: { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 25, width: 1440, height: 875 } }), getCursorScreenPoint: () => ({ x: 5, y: 500 }) },
    ready: () => server, data: () => bar.snapshot(), fail: () => { log.fails++; bar.fail() }, hidden: () => hidden, shared: () => shared, now: () => Date.now() + later, get keep() { return keep },
  })
  bar = bars.create({
    Tray, Menu: { buildFromTemplate: (items) => Object.assign(new EventEmitter(), { items }) }, nativeImage: { createFromPath: img, createEmpty: () => img('none') }, platform: 'darwin', card,
    api: async (u, o) => { if (o?.method) { did.push([u, o.body]); return {} } return { '/needs-you': S.needs, '/agent-map': S.map, '/passit': S.passit }[u] ?? {} },
    tellMain: async (js, show) => { told.push([js, show]); return true }, focus: () => import('../../shared/focus.js'), showApp: () => did.push(['showApp']), quit: () => did.push(['quit']), openLink: (u) => did.push(['link', u]), talk: () => did.push(['talk']),
    notify: (...a) => notes.push(a), ask: async () => ({ response: 1 }), shot: { check: async () => shotNo, take: () => did.push(['shot', log.win.up]), allow: () => did.push(['allow']) },
  })
  card.listen(ipc, { from: () => true, act: bar.do })
  bar.calls({ ...S.calls, next: [ON, NEXT] })
  bar.fleet({ agents: [] })
  const tray = Tray.one
  await until(() => tray.title === '3', 4000, 30)
  ok(tray.title === '3' && tray.set === 0 && log.made === 0, 'its icon says how many need you, a click on it is the card\'s, and no window is made until the pointer comes near', { title: tray.title, set: tray.set, made: log.made })

  let pressed = 0
  const press = () => { pressed = performance.now(); tray.emit('click', {}, at) }
  const isUp = () => (log.win?.up && log.win.opacity === 1 && card.isOpen() ? { shown: log.shownAt - pressed, clear: log.clearAt - pressed } : null)
  press()
  const cold = await until(isUp, 10000, 5)
  let stopped = 0
  for (const to of ['will-navigate', 'will-redirect']) log.win.emit(to, { preventDefault: () => { stopped++ } })
  ok(stopped === 2, 'its window goes to no other page, not by a redirect either', stopped)
  ok(!!cold && log.fails === 0 && log.win.opts.show === false && log.win.opts.frame === false && log.win.opts.type === PANEL.type && log.win.opts.webPreferences.sandbox === true, 'a click with nothing made ready opens it all the same: a panel with no frame', { cold, fails: log.fails })
  const B = log.win.bounds
  ok(B.x === 700 + 16 - 192 && B.y === 25 && B.width === 384 && B.height > 300 && B.height <= 875 + 28, 'under the icon, its size the card\'s', B)
  log.win.emit('blur')
  ok(!card.isOpen() && !log.win.up, 'a click anywhere else closes it')
  const times = []
  for (let i = 0; i < 12; i++) { await sleep(150); press(); const t = await until(isUp, 4000, 2); if (t) times.push(t); log.win.emit('blur') }
  const mid = (k) => Math.round(times.map((t) => t[k]).sort((x, y) => x - y)[Math.floor(times.length / 2)]), most = (k) => Math.round(Math.max(...times.map((t) => t[k])))
  console.log(`${which}: opening, made ready: ${mid('clear')} ms from the click to painted (longest ${most('clear')}); from nothing ${Math.round(cold.clear)} ms`)
  ok(times.length === 12 && mid('clear') < 150 && log.made === 1, 'made ready, it opens in under 150 ms, the same window each time', { times, made: log.made })

  press(); await until(isUp, 4000, 5)
  const words = () => log.win.page.evaluate(() => document.querySelector('.gcard')?.innerText || '')
  ok(/Needs You\s*3/.test(await words()) && /Release notes/.test(await words()), 'with what needs you in it', (await words()).slice(0, 200))
  press()
  ok(!card.isOpen(), 'a click on the icon again closes it')
  press(); await until(isUp, 4000, 5); await log.win.page.keyboard.press('Escape')
  ok(!!(await until(() => !card.isOpen(), 3000, 20)), 'Esc closes it')
  await sleep(400)
  {
    const could = {}
    for (const front of [false, true]) {
      main.front = front
      press(); await until(isUp, 4000, 5)
      log.onHide = () => { could[front] = main.can }
      await log.win.page.keyboard.press('Escape')
      await until(() => !card.isOpen(), 3000, 20)
      log.onHide = null
      await sleep(400)
    }
    main.front = false
    ok(could.false === false && could.true === true && main.can, "closed with the keyboard in it, over another app: Bridge AI's main window can't take it then, so it stays behind; where you were in that window, it has it again", { could, after: main.can })
  }
  const n = asked.length
  await sleep(4500)
  ok(asked.length === n && !(await words()), 'closed, its page asks for nothing and draws nothing', asked.slice(n))

  // Only the names it knows, each with what it's about looked at; and from its own window only.
  const from = (what, arg) => ipc.handles['bridge:card-do'](log.win.sent, what, arg)
  await sleep(400)
  const seen = () => JSON.stringify([did.filter((x) => x[0] !== '/counts/add'), told])
  const before = seen()
  for (const [k, a] of [['toString'], ['constructor'], ['tellMain', { js: '1' }], ['join', { id: 'nope', join: 'https://evil.example.com' }], ['stop', { id: "x'); alert(1)//" }], ['agent', { paneId: 'a b"c' }], ['meeting', { op: 'delete', id: 'r1' }]]) await from(k, a)
  ok(seen() === before, 'a name it does not know, a link the page made up, or an id that is not one: nothing done', did)
  ok(ipc.handles['bridge:card-do']({ sender: {} }, 'quit') === null && !did.some((x) => x[0] === 'quit'), "and another window's page can't use it")
  await from('join', { id: ON.id, join: 'https://evil.example.com' })
  await from('ask', { text: 'What is left?' })
  await from('agent', { paneId: 'w2', machine: 'm1', name: 'Docs site' })
  ok(did.some((x) => x[0] === 'link' && x[1] === ON.join) && told.some(([js, show]) => show && /bridge-ask-chief/.test(js) && /What is left\?/.test(js)) && told.some(([js]) => /remote:m1:w2/.test(js)), "what it does know is done: Join by the calendar's own link, a question to the Chief of Staff, an agent on another computer", { did, told })

  await from('agent', { paneId: 'p5', name: 'Customer records clean-up', view: 'terminal' })
  ok(told.some(([js]) => /"paneId":"p5","view":"terminal"/.test(js)), "all of a long command: the agent's own terminal", told.at(-1))
  await from('lost', { paneId: 'p1', machine: null, name: 'Release notes', why: "That didn't take. Open it to answer." })
  const note = notes.at(-1)
  note?.[2]?.()
  ok(/Release notes: your answer wasn't taken/.test(note?.[0]) && /didn't take/.test(note[1]) && /bridge-needs-you/.test(told.at(-1)[0]) && /"p1"/.test(told.at(-1)[0]), "an answer that wasn't taken once the card had closed: a notification, which opens Needs You at it", note)
  await from('lost', { paneId: 'p1', machine: null, name: 'Release notes', why: 'Already answered', moved: true })
  ok(notes.at(-1)[0] === 'Release notes' && notes.at(-1)[1] === "Already answered. Your answer wasn't sent.", "one that had been answered already isn't said as if something went wrong", notes.at(-1))

  // Screenshot: the card gone first; what's in the way said back, and nothing taken.
  press(); await until(isUp, 4000, 5)
  await from('shot')
  ok(did.find((x) => x[0] === 'shot')?.[1] === false && !card.isOpen(), 'Screenshot: the card is gone before the picture is taken')
  shotNo = { allow: true }
  press(); await until(isUp, 4000, 5)
  ok((await from('shot'))?.allow === true && card.isOpen() && did.filter((x) => x[0] === 'shot').length === 1, 'no screen access: the card stays to say so, and nothing is taken')
  log.win.emit('blur')
  hidden = true
  press(); await until(isUp, 4000, 5)
  ok(log.hidden === true, 'where the card is to be left out of pictures of the screen, that is asked as it opens')
  hidden = false; card.sharing()
  const asked2 = log.hidden
  hidden = true; shared = true; card.sharing()
  ok(asked2 === false && log.hidden === true && !card.isOpen(), "asked again whenever that changes, and it closes as you start to share: macOS 15 and later may show it all the same")
  press(); const byYou = await until(isUp, 4000, 5); card.sharing()
  ok(!!byYou && card.isOpen(), 'opened by you while you share, it stays')
  log.win.emit('blur')
  shared = false; card.sharing()

  // The menu, as ever, on a right click; and when the card can't come.
  tray.emit('right-click')
  const labels = tray.popped[0]?.items.map((i) => i.label) || []
  ok(['Ask Chief of Staff…', 'Start recording', 'Open Bridge AI', 'Quit Bridge AI'].every((l) => labels.includes(l)), 'a right click opens the menu, with all it had', labels)
  card.stop(); server = false
  press()
  ok(tray.popped.length === 2 && !card.window(), 'with no server to show it from, a click opens the menu: never nothing')
  server = true

  // Let go, with its memory, ten minutes after it was last open.
  press(); await until(isUp, 8000, 5); log.win.emit('blur')
  later = 9 * 60_000; card.tidy(); const kept = !!card.window()
  later = 11 * 60_000; card.tidy()
  ok(kept && !card.window(), 'its window is let go once it has been closed ten minutes')

  // Kept ready, where the computer has the memory: made by itself once the app has settled, there however
  // long it's closed, and gone with the icon; one whose page failed isn't made again and again.
  keep = true
  const look = (o) => bar.calls({ ...S.calls, next: [ON, NEXT], ...o })
  let t = 0
  const fresh = cards.create({ BrowserWindow: pageWindow(ctx, { said: {}, handles: {} }, { made: 0 }), platform: 'darwin', ready: () => true, keep: true, now: () => t, screen: {}, URL_BASE: kit.url })
  const madeBy = [1000, 15_000, 21_000].map((ms) => { t = ms; fresh.tidy(); return !!fresh.window() })
  fresh.stop()
  look()
  await sleep(1500)
  press()
  const first = await until(isUp, 8000, 5)
  log.win.emit('blur')
  const made = log.made
  later = 24 * 3600_000; look()
  // (At once: one click, so on a slow computer under half of what it took from nothing.)
  ok(madeBy.join() === 'false,false,true' && first?.clear < Math.max(150, cold.clear / 2) && card.window() && log.made === made, 'kept ready: not made as the app starts, there by itself after, open at once on the first click, and still there a day later', { madeBy, first, cold: cold.clear, made: [made, log.made] })
  log.win.emit('render-process-gone')
  later += 60_000; look(); const again = !!card.window()
  later += 11 * 60_000; look()
  ok(!again && !!card.window(), 'one whose page crashed is made again, but no sooner than ten minutes after', { again })
  look({ menuBar: false }); const without = !!card.window()
  look(); keep = false
  ok(!without, 'and with no icon there is no window')
  card.stop()
  later = 0

  // The glyph's dot while something's at work, and the time while a meeting records.
  // (Its icon was taken away and put back above: the one there now.)
  const icon = Tray.one
  const plain = icon.image.f
  bar.fleet({ agents: [{ paneId: 'w1', kind: 'claude', status: 'working', seq: 1 }] }); const work = icon.image.f
  bar.fleet({ agents: [{ paneId: 'w1', kind: 'claude', status: 'idle', seq: 2 }] })
  ok(plain === 'menubarTemplate.png' && work === 'menubarWorkTemplate.png' && icon.image.f === plain, 'its glyph has a dot while an agent works, and none once it stops', { plain, work })
  bar.calls({ ...S.calls, recording: STATES.recording.calls.recording })
  ok(icon.title === '● 12:34', 'and the time beside it while a meeting records', icon.title)
  bar.stop(); card.stop()
  await ctx.close()
})

// ---------- on a phone ----------
// What the phone's old bar had, each still a tap or two away: what needs you, a recording and its Stop,
// Focus, Notification sounds.
await part('on a phone', async () => {
  const pk = await startKit('smart-card-phone', { config: { home: { on: true } }, env: () => ({ BRIDGE_COMPUTER_NAME: "Alexandra's MacBook Pro" }) })
  try {
    await pk.api('/setup', { name: 'Tester' })
    const toneMic = () => { if (window.MediaDevices) MediaDevices.prototype.getUserMedia = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream } }
    const phone = async (name, o = {}) => {
      const as = (x) => (o.live ? { ...STATES[x], calls: undefined } : STATES[x]) // (live: the server's own word on what records)
      let S = o.S || as(name), asked
      const v = await page(b, pk.url, { phone: true, ...o, before: async (c) => { await noServiceWorker(c); asked = await answersFor(c, () => S); if (which === 'webkit') await c.addInitScript(toneMic); if (o.before) await o.before(c) } })
      await v.p.setViewportSize({ width: o.width || 390, height: o.height || 844 })
      await v.p.locator('.card-btn').waitFor({ timeout: 20000 })
      const btn = v.p.locator('.card-btn'), box = v.p.locator('.card-back > .gcard')
      return { ...v, asked, btn, box, state: (x) => { S = typeof x === 'string' ? as(x) : x }, open: async () => { await btn.click(); await box.waitFor({ timeout: 8000 }); await sleep(700) } }
    }
    for (const [width, height, look] of [[390, 844, { mode: 'light', theme: 'bridge' }], [320, 568, { mode: 'dark', theme: 'bridge' }]]) {
      for (const s of ['quiet', 'needs', 'busy', 'long', 'recording', 'paused', 'over', 'first']) {
        const c = await phone(s, { width, height, ...look })
        await c.open()
        const f = await phoneFaults(c.p, '.gcard'), sp = await spills(c.p, '.gcard')
        delete f.cut // (names and what's being done end in "…" by design)
        const has = { quiet: /Nothing needs you/, needs: /Release notes/, busy: /3 more/, long: /Scroll to the end/, recording: /Recording/, paused: /Paused at/, over: /The call ended/, first: /Set up your first agent/ }[s].test(await c.box.innerText())
        const g = await c.p.evaluate(() => { const r = document.querySelector('.gcard').getBoundingClientRect(); return { l: r.left, r: innerWidth - r.right, foot: innerHeight - r.bottom } })
        ok(has && !Object.keys(f).length && !sp.length && g.l >= 8 && g.r >= 8 && g.foot >= 8 && !c.errors.length, `${width}x${height}: ${s}: whole on the screen, each part a thumb's size, nothing past its edges`, { has, f, sp, g, errors: c.errors })
        await shot(c.p, `${which}-smart-card-phone-${width}-${s}`)
        await c.ctx.close()
      }
    }
    // One to open and read, with only its No here: each answer on one line, side by side.
    for (const [width, height, mode] of [[390, 844, 'light'], [390, 844, 'dark'], [320, 568, 'light'], [320, 568, 'dark']]) {
      const c = await phone('cut', { width, height, mode, theme: 'bridge' })
      await c.open()
      const said = await c.box.locator('.gc-need.open .gc-acts .btn').evaluateAll((l) => l.map((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = e.getBoundingClientRect(); return { is: e.innerText.trim(), lines: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size, top: Math.round(b.top), over: e.scrollWidth > e.clientWidth, right: b.right <= e.closest('.gcard').getBoundingClientRect().right - 8 } }))
      const f = await phoneFaults(c.p, '.gcard')
      delete f.cut
      ok(said.map((x) => x.is).join() === 'Open to Read It All,No' && said.every((x) => x.lines === 1 && !x.over && x.right && x.top === said[0].top) && !Object.keys(f).length, `${width}x${height}, ${mode}: one to open and read: Open to Read It All and No, each on one line`, { said, f })
      await shot(c.p, `${which}-smart-card-phone-${width}-cut-${mode}`)
      await c.ctx.close()
    }
    // Answered somewhere else, or here too late: its place says so, whole on the screen, then closes.
    for (const [width, height, look] of [[390, 844, { mode: 'dark', theme: 'bridge' }], [320, 568, { mode: 'light', theme: 'bridge' }]]) {
      const c = await phone('needs', { width, height, ...look })
      await c.open()
      const yes = c.box.locator('.gc-need.open .btn', { hasText: 'Yes' })
      const fits = async () => { const f = await phoneFaults(c.p, '.gcard'); delete f.cut; return { f, sp: await spills(c.p, '.gcard') } }
      const fine = (x) => !Object.keys(x.f).length && !x.sp.length
      c.state({ ...less('p1') })
      await c.box.getByText('No longer needs you').waitFor({ timeout: 8000 })
      const one = await fits()
      ok(!(await yes.count()) && /^Needs You\s*2$/.test((await c.box.locator('.gc-needs h3').innerText()).trim()) && fine(one), `${width}x${height}: answered somewhere else, it loses its Yes and No and the number leaves it out, nothing past its edges`, one)
      await shot(c.p, `${which}-smart-card-phone-${width}-answered-elsewhere`)
      ok(!!(await until(async () => !(await c.box.getByText('No longer needs you').count()), 5000, 50)), `${width}x${height}: and its place closes by itself`)
      await c.ctx.close()
      const l = await phone('push', { width, height, ...look })
      await l.open()
      l.state({ ...plus({ ...STATES.push, needs: needsOf() }, NEW), answer: { ok: false, why: 'changed', what: 'another wait' } })
      await l.box.locator('.gc-need.open .btn', { hasText: 'Yes' }).click()
      await l.box.locator('.gc-need.open', { hasText: 'npm run build' }).waitFor({ timeout: 5000 })
      ok(/It has changed since/.test(await l.box.innerText()) && !(await l.box.locator('.gc-said').count()), `${width}x${height}: answered too late, what it asks now is there, not as a mistake`, await l.box.innerText())
      await shot(l.p, `${which}-smart-card-phone-${width}-changed`)
      await l.ctx.close()
    }
    // Everything the menu has that isn't about the computer's own window is here too.
    for (const [state, M] of Object.entries(MENUS)) {
      const app = await appOf(M)
      const items = itemsOf(app, M.S)
      app.stop()
      const c = await phone('quiet', { width: 320, height: 640, S: M.S })
      await c.open()
      if (M.lost) await c.box.locator('.gc-calm.unsure').waitFor({ timeout: 8000 })
      const wrong = []
      let n = 0
      for (const x of items) {
        x.on = !!M.S.calls.recording // (a call that starts isn't on it)
        const own = onPhone(x)
        if (own && !own[1]) continue
        const place = own?.[1] || (x.kind === 'asks' ? (b) => b.locator('.gc-needs') : placeOf(x.label, x.kind)?.[1])
        if (!place) { wrong.push([x.label, 'has no place in the card']); continue }
        if (place.why) continue
        n++
        const menu = typeof place.menu === 'function' ? place.menu(x) : place.menu
        const late = /^(Now|Next): /.test(x.label) && !x.first
        if (menu || late) await openMenu(c.box, menu || MORE)
        const there = await place(c.box, x).first().waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false)
        if (!there) wrong.push([x.label, 'is not there'])
        if ((menu || late) && await c.box.locator('.gc-pop [role=menu]').count()) await c.p.keyboard.press('Escape')
      }
      ok(n > 3 && !wrong.length && !c.errors.length, `${state}: what the menu has for it is in the phone's card too (${n} of its ${items.length} items)`, { wrong, errors: c.errors })
      await c.ctx.close()
    }
    // The bar: the icon says what the menu bar's does.
    {
      const f = await phone('busy')
      const said = await until(async () => { const n = await f.btn.getAttribute('aria-label'); return /\b5 need you\b/.test(n) && n }, 10000)
      await f.open()
      const head = (await f.box.locator('.gc-head').first().innerText()).replace(/\s+/g, ' ').trim()
      ok(!!said && head === 'Needs You 5', 'what bots and other apps ask counts too: the same number on the icon and in the card', { icon: await f.btn.getAttribute('aria-label'), head })
      await f.ctx.close()
      const g = await phone('needs', { theme: 'forest' })
      await g.p.locator('.card-btn-n').waitFor({ timeout: 15000 }).catch(() => {})
      const on = await g.p.evaluate(() => { const n = document.querySelector('.card-btn-n'); return n && { ink: getComputedStyle(n).color, fill: getComputedStyle(n).backgroundColor } })
      ok(on?.ink === 'rgb(255, 255, 255)' && on.fill !== 'rgba(0, 0, 0, 0)', "on a theme's own colored bar the count is filled, white on it, so it reads there", on)
      await g.ctx.close()
    }
    const c = await phone('needs')
    ok(!!(await until(async () => (await c.btn.getAttribute('aria-label')) === 'Bridge AI: 3 need you', 10000)) && (await c.btn.innerText()).trim() === '3', 'its icon has how many need you, and says so', await c.btn.getAttribute('aria-label'))
    ok(await c.p.locator('.topbar').locator('.needs-chip, .rec-pill, .focus-btn, .sound-btn').count() === 0, 'and the bar has no other chip for it')
    await c.open()
    ok(await c.p.evaluate(() => document.activeElement.classList.contains('gcard')) && (await c.btn.getAttribute('aria-expanded')) === 'true', 'the card has the focus, not one of its buttons')
    // (As a person would: once it looks ready. On a slow computer it has only just come, and isn't.)
    await c.p.locator('.gc-need.open .gc-acts:not([data-wait]) .btn', { hasText: 'Yes' }).tap()
    ok(!!(await until(() => posts(c.asked).some(([, u, x]) => u === '/api/needs-you/answer' && x.paneId === 'p1' && x.n === '1'), 3000, 50)), 'Yes is taken here too', posts(c.asked))
    await c.p.locator('.gc-head', { hasText: 'Needs You' }).click()
    ok(!!(await until(async () => await c.p.locator('.ny-panel.phone').isVisible() && !(await c.box.count()), 8000)), 'its heading opens Needs You, and the card closes')
    await c.open()
    await c.p.keyboard.press('Escape')
    ok(!(await c.box.count()), 'Esc closes it')
    await c.open()
    await c.p.locator('.card-back').click({ position: { x: 195, y: 835 } })
    ok(!(await c.box.count()), 'and so does a tap outside it')
    // Focus and Notification sounds, as the bar had them.
    await c.open()
    await c.box.getByRole('switch', { name: 'Focus' }).click()
    ok(!!(await until(async () => (await pk.api('/config')).focus?.on === true, 5000)), 'Focus turns on from it')
    await c.box.getByRole('switch', { name: 'Focus' }).click()
    await until(async () => (await pk.api('/config')).focus?.on !== true, 5000)
    await c.box.getByRole('button', { name: 'More' }).click()
    await c.p.locator('.gc-pop').getByText('Notification sounds').click()
    ok(!!(await until(async () => (await pk.api('/config')).alertSounds === false, 5000)), 'and Notification sounds, in its menu, turns off')
    await pk.api('/alerts/sound', { on: true })
    ok(!c.errors.length, 'no page errors', c.errors)
    await c.ctx.close()

    // A recording on this phone: its time in the bar, its Stop first in the card.
    const r = await phone('quiet', { width: 320, height: 640, live: true })
    await r.open()
    await r.box.getByRole('button', { name: 'Start Recording' }).click()
    const time = r.p.locator('.card-btn .card-btn-time')
    ok(!!(await until(() => time.isVisible(), 15000)) && /^Bridge AI: Recording/.test(await r.btn.getAttribute('aria-label')), 'Start Recording: the bar has the time beside its icon, and says it records', await r.btn.getAttribute('aria-label'))
    r.state('needs')
    ok(!!(await until(async () => await r.p.locator('.card-btn-n').isVisible() && await time.isVisible(), 20000)), 'with something waiting on you too, both')
    const bar = await phoneFaults(r.p, '.topbar'); delete bar.cut
    ok(!Object.keys(bar).length, 'and the bar still fits at 320 px', bar)
    await shot(r.p, `${which}-smart-card-phone-bar-recording`)
    await r.open()
    const first = await r.p.evaluate(() => { const x = document.querySelector('.gcard .gc-live'), s = [...document.querySelectorAll('.gcard button')].find((e) => /Stop/.test(e.innerText)); return { top: x?.getBoundingClientRect().top - document.querySelector('.gcard').getBoundingClientRect().top, stop: s?.getBoundingClientRect().bottom } })
    ok(first.top < 24 && first.stop < 260, 'opened, the recording is first, its Stop there at a glance', first)
    await r.box.getByRole('button', { name: 'Stop', exact: true }).click()
    ok(!!(await until(async () => !(await pk.api('/meetings')).meetings.some((m) => m.status === 'recording') && !(await time.count()), 15000)), 'and Stop ends it')
    await r.ctx.close()

    // In the iPhone app: no lock screen card started, and one from before taken down, once. In the
    // Android app: its notification, as ever.
    for (const os of ['iPhone', 'Android']) {
      const v = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
      await noServiceWorker(v)
      await answersFor(v, () => STATES.working)
      await v.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) } catch { /* no storage */ } })
      const vp = await v.newPage()
      await vp.goto(`${pk.url}/api/config`)
      await vp.evaluate((os) => {
        window.acts = []; window.posted = []
        if (os === 'iPhone') window.bridgeNative = { post: (m) => window.posted.push(m), bundled: [], computers: [] }
        window.bridgeRelay = { WebSocket: class extends WebSocket { constructor(u) { super(`ws://${location.host}${u}`) } }, activity: (list) => window.acts.push(list), computers: { list: () => [{ relay: 'x', name: 'Studio', current: true }], open: () => {}, add: () => {}, forget: async () => {} } }
        document.open(); document.write('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style><iframe id="app" src="/"></iframe>'); document.close()
      }, os)
      await until(() => vp.evaluate((os) => (os === 'iPhone' ? window.posted.length : window.acts.length), os), 20000)
      await sleep(3000)
      const got = await vp.evaluate(() => ({ acts: window.acts.length, posted: window.posted.filter((m) => m.type === 'activity') }))
      ok(os === 'iPhone' ? got.acts === 0 && got.posted.length === 1 && got.posted[0].state.ended === true && got.posted[0].state.computer === '' && !got.posted[0].state.agents.length : got.acts > 0 && !got.posted.length, os === 'iPhone' ? 'the iPhone app: no lock screen card is started, and one from before is taken down' : 'the Android app: its notification still hears of the agents', got)
      await v.close()
    }
  } finally { await pk.stop() }
})

// ---------- its window, in real Electron ----------
const electron = which === 'chromium' ? electronBin() : null
if (!electron || (process.platform === 'linux' && !process.env.DISPLAY)) skip('its window in real Electron', which !== 'chromium' ? 'the same in either browser: run with Chromium' : electron ? 'no screen' : "Electron isn't installed (npm install in desktop/)")
else {
  await part('its window', async () => {
    const { _electron } = await import('playwright-core')
    const env = { ...process.env, KIT_URL: kit.url, KIT_DATA: kit.data }
    delete env.ELECTRON_RUN_AS_NODE
    const el = await _electron.launch({ executablePath: electron, args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []), path.join(TEST, 'stand-ins', 'menubar-app.cjs')], env, timeout: 60000 })
    try {
      await until(() => el.evaluate(() => !!globalThis.ready), 30000, 200)
      const E = (fn, arg) => el.evaluate(fn, arg)
      const S = STATES.needs
      await E((_e, needs) => { globalThis.needsFixture = needs }, S.needs)
      // (Its page asks for the same itself: the kit's own answer, no agents, had it on its first day.)
      await el.context().route(/\/api\/(needs-you|agent-map)(\?|$)/, (r) => r.fulfill({ json: /needs-you/.test(r.request().url()) ? S.needs : S.map }))
      await E(() => { globalThis.make('card', { platform: 'darwin', card: true }); globalThis.feed('card', { menuBar: true, calendar: null, next: [], recording: null, prompt: null, focus: false }) })
      const log = () => E(() => { const { win, card, ...c } = globalThis.cards.card; const { options, ...rest } = c; return { ...rest, options: { type: options?.type, focusable: options?.focusable, frame: options?.frame, sandbox: options?.webPreferences?.sandbox }, open: card.isOpen(), window: !!card.window(), bounds: card.window()?.getBounds() || null } })
      await until(() => E(() => globalThis.trayOf('card')?.title === '3'), 8000, 100)
      const t0 = await E(() => { const t = globalThis.trayOf('card'); return { title: t.title, menus: t.menus, quick: t.quickClicks } })
      ok(t0.title === '3' && t0.menus === 0 && t0.quick === true && !(await log()).made, 'its icon says how many need you, has no menu of its own on a click, and no window is made until the pointer comes near', { t0, log: await log() })

      // As a person does it: over the icon, then a click.
      const press = (id = 'card') => E((_e, id) => { const t = globalThis.trayOf(id); globalThis.pressedAt = performance.now(); t.emit('click', {}, t.getBounds()) }, id)
      const isUp = () => E(() => { const c = globalThis.cards.card; return c.up && c.opacity === 1 ? { shown: c.shownAt - globalThis.pressedAt, clear: c.clearAt - globalThis.pressedAt } : null })
      const shut = () => E(() => globalThis.cards.card.win.emit('blur'))
      // (Cold: no pointer over the icon first, as from the keys.)
      await press()
      const cold = await until(isUp, 10000, 10)
      ok(!!cold && (await log()).fails === 0, 'a click with nothing made ready opens it all the same', { cold, log: await log() })
      await shut()
      ok(!(await log()).open, 'a click anywhere else closes it')
      const times = []
      for (let i = 0; i < 12; i++) { await sleep(120); await press(); const t = await until(isUp, 4000, 5); if (t) times.push(t); await shut() }
      const mid = (k) => times.map((t) => t[k]).sort((a, z) => a - z)[Math.floor(times.length / 2)], worst = (k) => Math.max(...times.map((t) => t[k]))
      console.log(`opening: made ready ${Math.round(mid('shown'))} ms to shown, ${Math.round(mid('clear'))} ms to painted (worst ${Math.round(worst('shown'))} and ${Math.round(worst('clear'))}); from nothing ${Math.round(cold.shown)} and ${Math.round(cold.clear)} ms`)
      ok(times.length === 12 && mid('clear') < 150, 'made ready, it opens in under 150 ms', times)

      const mem = await E(async ({ app }) => { const w = globalThis.cards.card.win, pid = w.webContents.getOSProcessId(); const m = app.getAppMetrics().find((x) => x.pid === pid)?.memory; return { ...m, heap: await w.webContents.executeJavaScript('performance.memory?.usedJSHeapSize || 0'), alone: BrowserCount(pid) }; function BrowserCount(pid) { return globalThis.mainWin.webContents.getOSProcessId() !== pid } })
      console.log(`memory: its window's process ${Math.round((mem.workingSetSize || 0) / 1024)} MB in all, its page's own ${Math.round(mem.heap / 1048576)} MB (${mem.alone ? 'a process of its own' : "the main window's process"})`)

      await press(); await until(isUp, 4000, 10)
      const w = await log()
      ok(w.options.type === PANEL.type && w.options.frame === false && w.options.sandbox === true && w.bounds.width === 384 && w.bounds.x === 700 + 16 - 192 && w.bounds.y === 25, 'a panel with no frame, under the icon', w)
      const words = await E(() => globalThis.cards.card.win.webContents.executeJavaScript("document.querySelector('.gcard').innerText"))
      ok(/Needs You\s*3/.test(words) && /Release notes/.test(words), 'with what needs you in it', words.slice(0, 200))
      await press()
      ok(!(await log()).open, 'a click on the icon again closes it')
      await press(); await until(isUp, 4000, 10)
      await E(() => globalThis.cards.card.win.webContents.executeJavaScript("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))"))
      ok(!!(await until(async () => !(await log()).open, 3000, 30)), 'Esc closes it')
      const asleep = await E(async () => { const js = (s) => globalThis.cards.card.win.webContents.executeJavaScript(s); await new Promise((r) => setTimeout(r, 300)); await js("window.__n = 0; const f = window.fetch; window.fetch = (...a) => { window.__n++; return f(...a) }; 1"); await new Promise((r) => setTimeout(r, 4500)); return js('({ asked: window.__n, drawn: !!document.querySelector(".gcard") })') })
      ok(asleep.asked === 0 && !asleep.drawn, 'closed, its page asks for nothing and draws nothing', asleep)

      // Only the names it knows, with what they're about checked.
      const said = () => E(() => ({ told: globalThis.told.length, did: globalThis.did.length, links: globalThis.links.length }))
      const from = (what, arg) => E((_e, [what, arg]) => globalThis.cards.card.win.webContents.executeJavaScript(`window.bridgeApp.card.do(${JSON.stringify(what)}, ${JSON.stringify(arg)})`), [what, arg])
      const before = await said()
      for (const [k, a] of [['toString'], ['constructor'], ['tellMain', { js: '1' }], ['join', { id: 'nope', join: 'https://evil.example.com' }], ['stop', { id: "x'); alert(1)//" }], ['agent', { paneId: 'a b"c' }], ['meeting', { op: 'delete', id: 'r1' }], ['pass', { id: 'nobody', to: 'x' }]].slice(0, 7)) await from(k, a)
      ok(JSON.stringify(await said()) === JSON.stringify(before), 'a name it does not know, a link the page made up, or an id that is not one: nothing done', { before, after: await said() })
      const other = await E(() => globalThis.mainWin.webContents.executeJavaScript("window.bridgeApp.card.do('quit', null)"))
      ok(other === null && !(await E(() => globalThis.did.some((x) => x[0] === 'quit'))), "and the app's other windows can't use it")

      // Screenshot: the card gone before the picture; what's in the way said back.
      await press(); await until(isUp, 4000, 10)
      await from('shot')
      const shotAt = await E(() => globalThis.did.find((x) => x[0] === 'shot'))
      ok(shotAt?.[1] === false, 'Screenshot: the card is gone before the picture is taken', shotAt)
      await E(() => { globalThis.shotNo = { allow: true } })
      await press(); await until(isUp, 4000, 10)
      const no = await from('shot')
      ok(no?.allow === true && (await log()).open && (await E(() => globalThis.did.filter((x) => x[0] === 'shot').length)) === 1, 'no screen access: the card stays to say so, and nothing is taken', no)
      await shut()

      // The menu, as ever, on a right click; and when the card can't come.
      await E(() => globalThis.trayOf('card').emit('right-click'))
      const menu = await E(() => { const t = globalThis.trayOf('card'); return { popped: t.popped, labels: t.poppedMenu?.items.map((i) => i.label) || [] } })
      ok(menu.popped === 1 && ['Ask Chief of Staff…', 'Start recording', 'Open Bridge AI', 'Quit Bridge AI'].every((l) => menu.labels.includes(l)), 'a right click opens the menu, with all it had', menu)
      await E(() => { globalThis.serverGone = true; globalThis.cards.card.card.stop() })
      await press()
      ok((await E(() => globalThis.trayOf('card').popped)) === 2, 'with no server to show it from, a click opens the menu: never nothing')
      await E(() => { globalThis.serverGone = false })

      // Let go, with its memory, ten minutes after it was last open.
      await press(); await until(isUp, 8000, 10); await shut()
      await E(() => { globalThis.later = 9 * 60_000; globalThis.cards.card.card.tidy() })
      const kept = (await log()).window
      await E(() => { globalThis.later = 11 * 60_000; globalThis.cards.card.card.tidy() })
      ok(kept && !(await log()).window, 'its window is let go once it has been closed ten minutes')
      await E(() => { globalThis.later = 0 })

      // The glyph's dot, while something's at work.
      const pic = () => E(() => { const t = globalThis.trayOf('card'); return t.image.toBitmap().toString('base64') })
      const plain = await pic()
      await E(() => globalThis.bars.card.b.fleet({ agents: [{ paneId: 'w1', kind: 'claude', status: 'working', seq: 1 }] }))
      const work = await pic()
      await E(() => globalThis.bars.card.b.fleet({ agents: [{ paneId: 'w1', kind: 'claude', status: 'idle', seq: 2 }] }))
      ok(work !== plain && (await pic()) === plain, 'its glyph has a dot while an agent works, and none once it stops')
      await E((_e, r) => globalThis.feed('card', { menuBar: true, next: [], recording: r, prompt: null }), { id: 'r1', title: 'Weekly sync', status: 'recording', seconds: 754 })
      ok(/^● 12:3/.test(await E(() => globalThis.trayOf('card').title)), 'and the time while a meeting records, whichever shows its card')
    } finally { await el.close().catch(() => {}) }
  })
}

await b.close()
await kit.stop()
process.exit(done().fail ? 1 : 0)
