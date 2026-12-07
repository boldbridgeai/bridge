// Ask From Any App in a real window of the desktop app's (Electron: desktop/askapp.js itself, its
// preload and its page, test/stand-ins/ask-window.cjs), the Mac's helper stood in for, so it runs on
// any computer and nobody at it sees, clicks or types into it. ⌘⇧J tapped in "TextEdit": the window,
// in the middle at the top of the screen, always on top, out of pictures of the screen, clicks going
// through it but for the box; the box with what's in front (TextEdit's window and what's selected
// there), and the keyboard asked for; the window grown to fit it, its top kept. Asked: to Chief of
// Staff (a stand-in Claude Code), and its answer back in the window. Paste: refused without
// Accessibility, then into TextEdit (its pid), TextEdit brought back to the front first. Copy. A
// picture of the window: Screen Recording asked the first time. A reminder that comes due: shown in
// the window by itself.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { checks, startKit, electronBin, until, sleep, TEST, OUT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('ask-window')
const electron = electronBin()
async function display() {
  if (process.platform !== 'linux' || process.env.DISPLAY) return {}
  const n = 90 + Math.floor(Math.random() * 400)
  const x = spawn('Xvfb', [`:${n}`, '-screen', '0', '1920x1080x24', '-nolisten', 'tcp'], { stdio: 'ignore' })
  const failed = await new Promise((r) => { x.once('error', () => r(true)); setTimeout(() => r(false), 1000) })
  return failed ? null : { DISPLAY: `:${n}`, xvfb: x }
}
const screenOk = electron && !IS_WIN ? await display() : null
if (!electron || !screenOk) {
  skip('Ask From Any App in a real window', !electron ? "Electron isn't installed (npm install in desktop/, or set BRIDGE_TEST_ELECTRON)" : IS_WIN ? 'its stand-in helper is a shell script' : 'no screen, and no Xvfb to make one')
  process.exit(done().fail ? 1 : 0)
}

const kit = await startKit('ask-window', { env: { CLAUDE_STAND_IN: 'fresh', BRIDGE_REMINDER_TICK_MS: '300' }, window: true })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { _electron } = await import('playwright-core')
const helper = path.join(kit.bin, 'bridgekeys-ask')
fs.writeFileSync(helper, `#!/bin/sh\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'bridgekeys.cjs')}" "$@"\n`, { mode: 0o755 })
const log = path.join(kit.bin, 'bridgekeys.log')
const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
let el = null
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  await kit.api('/settings', { trials: { 'ask-anywhere': true } }, 'PATCH')
  // On a Mac, as the helper is a Mac's (elsewhere the same, the platform said to be one).
  const env = { ...process.env, KIT_URL: kit.url, KIT_DATA: kit.data, KIT_WINDOW: kit.windowSecret, BRIDGE_KEYS: helper, BRIDGEKEYS_PRESS: '1', BRIDGEKEYS_HOLD: '60', BRIDGEKEYS_LOG: log, ...(screenOk.DISPLAY ? { DISPLAY: screenOk.DISPLAY } : {}) }
  delete env.ELECTRON_RUN_AS_NODE
  if (process.platform !== 'darwin') { skip('Ask From Any App in a real window, a Mac\'s helper', 'the helper stood in for is a Mac\'s: this checks the window on a Mac'); throw Object.assign(new Error('skip'), { skip: true }) }
  el = await _electron.launch({ executablePath: electron, args: [...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []), path.join(TEST, 'stand-ins', 'ask-window.cjs')], env, timeout: 60000 })
  const ctx = el.context()
  // The chief's chat: your message, then its reply.
  let mark = null
  // (Fetched again from here, past the app's own headers: the window's, as the app adds it.)
  await ctx.route(/\/api\/ask$/, async (r) => { const res = await r.fetch({ headers: { ...r.request().headers(), 'x-bridge-window': `test.${kit.windowSecret}` } }); const j = await res.json().catch(() => ({})); mark = j.mark || mark; await r.fulfill({ status: res.status(), json: j }) })
  await ctx.route(/\/api\/agents\/[^/]+\/transcript$/, (r) => r.fulfill({ json: { messages: mark ? [{ role: 'user', text: mark }, { role: 'assistant', text: 'Yes: it says the fees paid.' }] : [] } }))
  // Tapped in TextEdit (the stand-in helper presses it as the key is set).
  const w = await until(() => el.windows().find((x) => x.url().includes('anywhere=1')), 20000, 100)
  ok(!!w, 'tapped in another app: a window of its own, the app\'s page in it')
  if (!w) throw new Error('no window')
  await w.waitForSelector('.ask-box textarea', { timeout: 15000 })
  const line = await w.locator('.ask-ctx').innerText().catch(() => '')
  ok(/^TextEdit · Notes\.txt · “the selected words”/.test(line), 'the box, with what\'s in front: TextEdit\'s window and what\'s selected there', line)
  const read = calls().find((c) => c.args[0] === 'context')
  ok(read?.args.includes('--no-copy') && read.args.includes('4242'), 'read of TextEdit (its pid), never with ⌘C while the key may be held', read)
  await sleep(600)
  const st = await el.evaluate(({ screen }) => { const x = globalThis.askWin; const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; return { b: x.getBounds(), a, top: x.isAlwaysOnTop(), focusable: x.isFocusable(), visible: x.isVisible(), through: x.through, did: globalThis.did } })
  ok(st.top && st.visible && st.b.y === st.a.y + 2 && Math.abs(st.b.x + st.b.width / 2 - (st.a.x + st.a.width / 2)) <= 1, 'in the middle at the top of the screen, over the others', st.b)
  ok(st.b.height > 100 && st.b.width >= 480, 'grown to fit the box (its top kept)', st.b)
  ok(st.focusable === true && st.did.focus > 0 && st.did.steal > 0, 'the keyboard asked for, for the box (a Mac lets it take it only for that)', st)
  ok(JSON.stringify(st.through) === '[true,true]' || JSON.stringify(st.through) === '[false,true]', 'clicks go through it but for the box', st.through)
  // Asked: to Chief of Staff, started for it; the answer back in the window.
  await w.locator('.ask-text').fill('Does this match what we agreed?')
  await w.locator('.ask-text').press('Enter')
  ok(!!(await until(async () => /Yes: it says the fees paid/.test(await w.locator('.ask-answer').innerText().catch(() => '')), 30000, 300)), 'asked: Chief of Staff\'s answer comes back in the window', await w.locator('.ask').innerText().catch(() => ''))
  ok(!!(await until(() => { try { return fs.readFileSync(path.join(kit.home, 'claude-started.log'), 'utf8').includes('(Asked from TextEdit) Does this match what we agreed?') } catch { return false } }, 20000, 300)), 'Chief of Staff started with the ask as its first message, from TextEdit')
  // Paste: refused without Accessibility; then into TextEdit, brought back to the front first.
  await w.locator('.ask-answer button', { hasText: 'Paste into TextEdit' }).click()
  ok(!!(await until(async () => /Pasting needs Accessibility/.test(await w.locator('.ask-answer').innerText()), 5000, 100)) && !calls().some((c) => c.text), 'Paste without Accessibility: said so, with Allow it, nothing pressed')
  await el.evaluate(() => { globalThis.allow.ax = true })
  await w.locator('.ask-answer button', { hasText: 'Paste into TextEdit' }).click()
  const said = await until(async () => /Pasted into TextEdit/.test(await w.locator('.ask').innerText().catch(() => '')), 8000, 50)
  ok(!!said && calls().some((c) => c.text === 'Yes: it says the fees paid.'), 'allowed: pasted by the helper, and said so')
  const p = calls().find((c) => c.text)
  const did = await el.evaluate(() => globalThis.did)
  ok(p?.args.join(' ') === '--pid 4242' && did.brought.includes('com.apple.TextEdit'), 'into TextEdit (its pid), brought back to the front first', { args: p?.args, brought: did.brought })
  ok(!did.shortcuts.length || did.shortcuts.every((s) => s === 'Escape'), 'nothing global taken but Esc while it waited', did.shortcuts)
  // A reminder that comes due: the window shows it by itself.
  const r = await kit.app('/ask', { text: 'Remind me to stretch in 10 minutes' })
  await kit.app(`/reminders/${r.reminder.id}`, { at: new Date(Date.now() - 1000).toISOString() }, 'PATCH')
  ok(!!(await until(async () => /stretch/i.test(await w.locator('.ask-due').innerText().catch(() => '')), 15000, 200)), 'a reminder that comes due: shown in the window by itself', await w.locator('.ask-root').innerText().catch(() => ''))
  ok(await el.evaluate(() => globalThis.askWin.isVisible()), 'the window shown for it')
  await w.locator('.ask-due button', { hasText: 'Done' }).click()
  ok(!!(await until(async () => (await kit.api('/reminders?all=1')).reminders.find((x) => x.id === r.reminder.id)?.done, 5000, 200)), 'Done: ticked off')
} catch (e) {
  if (!e.skip) { ok(false, `crashed: ${e.stack}`); console.log(kit.log().slice(-1500)) }
} finally {
  await el?.close().catch(() => {})
  kit.stop()
  screenOk?.xvfb?.kill()
}
process.exit(done().fail ? 1 : 0)
