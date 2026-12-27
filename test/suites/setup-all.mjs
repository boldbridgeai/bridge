// Settings › Agents & Models › Agents' Set up list, in the browser named by BRIDGE_TEST_BROWSER, on a
// computer with nothing set up (on a Mac, one without Apple's command line developer tools,
// simulated). The first run asks about none of it and sets none of it going (until 3.31 it was its
// second step); the list says what each is for, and before it starts, what you'll see. One click sets
// it all going in the background (Node.js and the speech model downloaded by the server, the programs
// installed in one terminal tab: on a Mac, scripts/setup-mac.sh with the developer tools, Homebrew,
// whose installer brings them, then icalBuddy; speech needs no program, only its model), the list
// says how each is doing, and what needs you says so where you are: the Mac's password, typed right
// there in Settings, into that tab, said to be the one you log in with and to show nothing as you
// type (a download that can't get through says why; closing the terminal tab puts what it was
// installing back to Not set up; the button again once nothing's going).
// Settings closed, the top bar says "Setting up · n of N" (or that it needs you) until it's done, one
// click from what needs you.
// Nothing real runs: the kit's stand-in installer runs instead of setup-mac.sh (and asks for a
// password as it does), xcode-select is a stand-in, and Node.js and the model have nowhere to
// download from, so they say they didn't work.
// Then "Just what agents need" (Node.js alone), asked for straight from the server: never the
// developer tools, no terminal, nothing waiting for you. Then a computer with Node.js and the
// speech model already: neither is offered or downloaded again. On a Mac (with Homebrew here and
// still no developer tools) the tools install without Homebrew's installer, and once all of it is in
// the top bar's Setting up goes away by itself; elsewhere that's all there is, so it says everything
// is set up already. Last, a Mac that has the developer tools: they aren't offered.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startSpeechModels, checks, until, browser, page, shot, IS_MAC, devToolsStandIn, installDevTools, listening, pastSetup } from '../lib/harness.mjs'

const { ok, done } = checks('setup-all')
const kit = await startKit('setup-all', { env: ({ bin }) => { if (IS_MAC) devToolsStandIn(bin); return {} } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const logOf = (k, f) => (fs.existsSync(path.join(k.bin, f)) ? fs.readFileSync(path.join(k.bin, f), 'utf8').trim().split('\n').filter(Boolean) : [])
const installs = () => logOf(kit, 'installs.log')
const passwords = (k = kit) => logOf(k, 'passwords.log').length
const states = (plan) => Object.fromEntries(plan.items.map((i) => [i.id, i.state]))
const ids = (plan) => plan.items.map((i) => i.id)
// The password typed into the Set up Bridge AI tab, as from its own tab.
const typePassword = async (k) => { const plan = await k.api('/setup/plan'); if (plan.paneId) await k.api(`/panes/${encodeURIComponent(plan.paneId)}/text`, { text: 'secret', enter: true }) }
// Settings at its Set up list, as a link to it opens it; and closed again.
const openList = async (p) => { await listening(p, 'bridge-open-settings'); await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'setup' } }))); await p.locator('#st-setup .sa-list, #st-setup .sa-all').first().waitFor({ timeout: 15000 }) }
const closeSettings = async (p) => { await p.keyboard.press('Escape'); await p.waitForSelector('.modal.settings', { state: 'detached', timeout: 5000 }).catch(() => {}) }
const button = (p) => p.locator('#st-setup .btn', { hasText: /^(Set up everything that's left|Setting up…)$/ })
const chip = (p) => p.innerText('.setup-chip', { timeout: 1000 }).catch(() => '')

try {
  const before = await kit.api('/setup/plan')
  ok(before.items.every((i) => i.state !== 'done' || i.id === 'mail') && !before.running, 'a new computer: nothing set up yet', states(before))
  ok(IS_MAC ? ids(before).includes('devtools') : !ids(before).includes('devtools'), IS_MAC ? 'a Mac without Apple\'s developer tools: Everything offers them' : 'not a Mac: no developer tools to offer', ids(before))
  ok(!before.run && !before.needsYou, 'nothing going, nothing waiting for you yet', before)

  const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
  // The first run neither asks about it nor starts any of it.
  await pastSetup(p)
  await p.waitForTimeout(800)
  const past = await kit.api('/setup/plan')
  ok(!past.run && !past.running && !past.needsYou && !installs().length && !(await chip(p)), 'the first run sets none of it going, and the top bar says nothing of it', past.run)
  await openList(p)
  const mailHere = before.items.find((i) => i.id === 'mail')?.state === 'done'
  if (IS_MAC) {
    const said = await p.innerText('#st-setup')
    ok(/Apple's command line tools/.test(said) && /About 1 GB/.test(said), 'the list says it brings Apple\'s developer tools, and how big they are', said)
    ok(/It asks for your computer's password once, typed here, and carries on in the background\. If macOS opens a window for the developer tools, click Install, then Agree\./.test(await p.innerText('#st-setup .sa-expect').catch(() => '')), 'and before it starts, that it asks for the password once, right here, and what to click if macOS opens its window', said)
    ok(await p.locator('#st-setup .sa-list .sa-item[data-id="calendar"] button').count() === 0, 'what macOS asks about waits for its own Allow, once there\'s something to allow')
  } else ok(!(await p.$('.sa-expect')), 'not a Mac: nothing that asks, so nothing to expect')
  await shot(p, `${tag}setup-all-before`)
  await button(p).click()
  await p.waitForSelector('.sa-list', { timeout: 10000 })
  const names = await p.$$eval('#st-setup .sa-list .sa-item b', (l) => l.map((x) => x.innerText))
  ok(names.join('|') === (IS_MAC ? `Node.js|Developer tools|Homebrew|Meeting notes|Voice notes|Your calendar${mailHere ? '' : '|Mail'}` : 'Node.js|Meeting notes|Voice notes'), 'the list of what it sets up, Node.js first', names)
  if (mailHere) ok((await p.innerText('.sa-kept').catch(() => '')) === 'Already set up, so left as it is: Mail', 'what\'s set up already isn\'t listed, just named', await p.innerText('.sa-kept').catch(() => ''))
  // The calendar's two rows say what they're for in plain words: the computer's password once, no
  // program behind them named, and "computer", not "Mac" (Settings › Agents & Models › Set up too).
  if (IS_MAC) {
    const about = async (id) => (await p.locator(`.sa-item[data-id="${id}"] small`).first().innerText()).trim()
    ok(await about('homebrew') === "Installs the small program the calendar needs. It asks for your computer's password once, typed here." && await about('calendar') === "Your meetings in Bridge AI: a small program reads your computer's calendar, then Bridge AI asks to see it.", "the calendar's rows say what they're for, and that the computer's password is asked once, naming no program", [await about('homebrew'), await about('calendar')])
    if (!mailHere) ok(await about('mail') === "Full Disk Access, to read Mail's own index for the Inbox. Nothing leaves this computer.", "Mail's row says nothing leaves this computer", await about('mail'))
  }
  const started = (await until(async () => { const x = await kit.api('/setup/plan'); return x.run && x }, 8000)) || {}
  ok(started.run?.level === 'full' && started.run.ids.join('|') === names.map((n) => ({ 'Node.js': 'node', 'Developer tools': 'devtools', Homebrew: 'homebrew', 'Meeting notes': 'meetings', 'Voice notes': 'voice', 'Your calendar': 'calendar', Mail: 'mail' })[n]).join('|'), 'the run remembers what it set out to do (the top bar counts those)', started.run)

  // One terminal tab for the programs: setup-mac.sh, with the developer tools left to Homebrew's
  // installer, which brings them (setup-mac checks they're never installed twice).
  if (IS_MAC) {
    const line = await until(() => installs().find((l) => /setup-mac\.sh/.test(l)), 15000)
    ok(/^\/bin\/bash '?\S*\/scripts\/setup-mac\.sh'? devtools homebrew ical-buddy$/.test(line || ''), 'the programs: one line, the developer tools, Homebrew, then icalBuddy (speech needs no program: not whisper.cpp, not ffmpeg)', line)
    ok((line?.match(/\bdevtools\b/g) || []).length === 1 && !/softwareupdate|xcode-select/.test(line || ''), 'the developer tools once, by Homebrew\'s installer', line)
    ok(installs().length === 1, 'in one terminal tab', installs())
    const tabs = (await kit.api('/fleet')).tabs || []
    ok(tabs.some((x) => x.label === 'Set up Bridge AI'), 'the tab is called Set up Bridge AI', tabs.map((x) => x.label))

    // It asks for the computer's password: setup says so where you are, with that tab's terminal in place.
    ok(!!(await until(async () => (await kit.api('/setup/plan')).needsYou === 'password', 15000)), 'the tab asks for the computer\'s password: setup needs you')
    const term = await until(() => p.$('.sa-you .sa-term .xterm'), 15000)
    const you = await p.innerText('.sa-you').catch(() => '')
    ok(!!term && /Needs you/.test(you) && /Your computer's password, once: the one you log in to it with/.test(you) && !/\bMac\b/.test(you) && /Nothing shows as you type/.test(you), 'the list says it needs your password (the one you log in with, nothing showing as you type), with the terminal to type it in right there', you)
    ok(!!(await until(async () => /Password for this computer, to set up Bridge AI:/.test(await p.innerText('.sa-you .sa-term').catch(() => '')), 5000)), 'and the question is in view in that terminal', await p.innerText('.sa-you .sa-term').catch(() => ''))
    await shot(p, `${tag}setup-all-needs-you`)
    if (term) {
      await p.click('.sa-you .sa-term .terminal-host')
      await p.keyboard.type('secret')
      await p.keyboard.press('Enter')
    }
    ok(!!(await until(() => passwords() === 1, 10000)), 'typed there, it reaches the tab', passwords())
    ok(!!(await until(async () => !(await kit.api('/setup/plan')).needsYou && !(await p.$('.sa-you')), 10000)), 'and then nothing needs you: it carries on in the background')
  } else ok(installs().length === 0, 'not a Mac: no Homebrew, and nothing installed in a terminal', installs())

  // Downloads go nowhere in a test: they say so, with no real download.
  const plan = await until(async () => { const x = await kit.api('/setup/plan'); return x.items.find((i) => i.id === 'node')?.state === 'failed' && x }, 20000)
  ok(!!plan, 'Node.js with nowhere to download from: it says it didn\'t work', plan && states(plan))
  const voice = await until(async () => (await kit.api('/voice')).error, 15000)
  ok(!!voice, 'the speech model, asked for once Node.js was done, from the test\'s address, not huggingface.co', voice)
  const rowText = (n) => p.locator('.sa-item', { hasText: n }).innerText({ timeout: 3000 }).catch(() => '')
  if (IS_MAC) for (const n of ['Developer tools', 'Your calendar']) ok(/Installing…/.test(await rowText(n)), `${n}: installing`, await rowText(n))
  await shot(p, `${tag}setup-all-going`)

  // A download that can't get through says why, in the list too, not "fetch failed".
  ok(/^Can't reach 127\.0\.0\.1:9\./.test(voice || ''), 'a download with no way through says it can\'t reach the address', voice)
  const voiceRow = await until(async () => { const s = await p.locator('.sa-item', { hasText: 'Voice notes' }).innerText(); return /Can't reach/.test(s) && s }, 10000)
  ok(!!voiceRow && !/fetch failed/.test(voiceRow), 'and the list shows that', voiceRow)

  // Closing the terminal tab: what it was installing is Not set up again. With nothing going and
  // some of it not done, the button again.
  if (IS_MAC) {
    const tab = ((await kit.api('/fleet')).tabs || []).find((x) => x.label === 'Set up Bridge AI')
    await kit.api(`/tabs/${tab.tabId}/close`, {})
    const after = await until(async () => { const x = await kit.api('/setup/plan'); return !x.running && x }, 15000)
    ok(!!after && ['devtools', 'homebrew', 'calendar'].every((id) => after.items.find((i) => i.id === id)?.state === 'todo'), 'the terminal tab closed: what it was installing is Not set up again', after && states(after))
  }
  ok(!!(await until(async () => await button(p).isEnabled().catch(() => false) && /Set up everything that's left/.test(await button(p).innerText()), 15000)), 'nothing going and some of it not done: Set up everything that\'s left, again')
  await shot(p, `${tag}setup-all-again`)
  if (IS_MAC) {
    await button(p).click()
    ok(!!(await until(() => installs().length === 2, 15000)), 'which installs the programs again, in a new tab', installs())
    ok(!!(await until(async () => (await kit.api('/setup/plan')).needsYou === 'password', 15000)), 'and asks for the password again')
  }
  await closeSettings(p)

  // The top bar: what needs you, one click from it; then how far it is; then what's left, until you've seen it.
  if (IS_MAC) {
    ok(/^Setup needs you · \d of \d$/.test((await until(async () => { const x = await chip(p); return /needs you/.test(x) && x }, 10000)) || ''), 'the top bar says setup needs you, and how far it is', await chip(p))
    await shot(p, `${tag}setup-all-chip-needs-you`)
    await typePassword(kit)
    const going = await until(async () => { const x = await chip(p); return /^Setting up · \d of \d$/.test(x) && x }, 15000)
    ok(!!going, 'the password in: the top bar says it\'s setting up, and how far', await chip(p))
    await shot(p, `${tag}setup-all-chip-going`)
    const tab = ((await kit.api('/fleet')).tabs || []).find((x) => x.label === 'Set up Bridge AI')
    if (tab) await kit.api(`/tabs/${tab.tabId}/close`, {})
  }
  // Nothing going, some of it didn't work (Node.js, the model): it needs you, until you've looked.
  ok(/^Setup needs you · \d of \d$/.test((await until(async () => { const x = await chip(p); return /needs you/.test(x) && !(await kit.api('/setup/plan')).running && x }, 20000)) || ''), 'nothing going and some of it left: the top bar says so', await chip(p))
  const shown = !!(await p.$('.setup-chip'))
  if (shown) await p.click('.setup-chip')
  else await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'setup' } })))
  await p.waitForSelector('#st-setup .sa-list .sa-item', { timeout: 10000 })
  ok(shown && !!(await until(async () => !(await p.$('.setup-chip')), 5000)), 'one click opens Settings › Agents & Models › Agents\' Set up list, and the top bar\'s goes')

  ok(await p.locator('#st-setup .sa-list .sa-item').count() === names.length, 'the same list, in whichever state each is')
  await shot(p, `${tag}setup-all-settings`)
  ok(errors.length === 0, 'no page errors', errors)
  await ctx.close()

  // Just what agents need: Node.js alone, nothing installed in a terminal, never the developer tools.
  const n = installs().length
  const basic = await kit.api('/setup/run', { level: 'basic' })
  ok(basic.items.find((i) => i.id === 'node') && installs().length === n, 'Just what agents need: Node.js only, nothing else installed', installs().slice(n))
  ok(basic.run?.ids.join('|') === 'node' && !basic.needsYou && !basic.openId, 'it sets out to do Node.js alone (never the developer tools), with no terminal and nothing waiting for you', basic.run)

  // ---------- a computer with Node.js and the speech model already ----------
  // Neither is installed again or offered: named once as already set up. On a Mac, Homebrew is
  // here and the developer tools aren't: they install without Homebrew's installer, once.
  const models = await startSpeechModels('setup-all')
  const had = await startKit('setup-all-have', { env: (dirs) => { if (IS_MAC) devToolsStandIn(dirs.bin); return models.env()(dirs) } })
  try {
    had.program('npx', '// Node.js\'s npx, already on this computer.\n')
    if (IS_MAC) had.program('brew', '// Homebrew, already on this computer.\n')
    fs.mkdirSync(path.join(had.data, 'models', 'parakeet-v3'), { recursive: true })
    for (const [n, body] of Object.entries(models.files)) fs.writeFileSync(path.join(had.data, 'models', 'parakeet-v3', n), body)
    const hadInstalls = () => logOf(had, 'installs.log')
    const h = await page(b, had.url, { mode: 'light', theme: 'sky' })
    await pastSetup(h.p)
    await openList(h.p)
    if (IS_MAC) {
      // A Mac still has the developer tools and icalBuddy to set up.
      const kept = await h.p.innerText('#st-setup .sa-kept').catch(() => '')
      ok(/^Already set up, so left as it is: Node\.js, Homebrew, Meeting notes,? (and )?Voice notes\b/.test(kept), 'the list names what\'s here already (Homebrew and the speech model too), and leaves it as it is', kept)
      const listed = await h.p.$$eval('#st-setup .sa-list .sa-item b', (l) => l.map((x) => x.innerText))
      ok(listed.join('|') === 'Developer tools|Your calendar', 'what\'s left: the developer tools and the calendar (not Node.js, speech or Homebrew)', listed)
      await button(h.p).click()
      const line = await until(() => hadInstalls().find((l) => /setup-mac\.sh/.test(l)), 15000)
      ok(/setup-mac\.sh'? devtools brew=\S*\/brew ical-buddy$/.test(line || '') && !/\bhomebrew\b/.test(line || ''), 'the programs: the developer tools by setup-mac.sh itself, once (softwareupdate, as Homebrew\'s installer does), then icalBuddy with the Homebrew that\'s here', line)
      ok(!!(await until(async () => (await had.api('/setup/plan')).needsYou === 'password', 15000)), 'the developer tools need the password: setup says so')
      await typePassword(had)
      ok(!!(await until(async () => !(await had.api('/setup/plan')).needsYou, 10000)), 'typed in the tab, it carries on')
      await closeSettings(h.p)
      const was = await until(async () => { const x = await chip(h.p); return /Setting up/.test(x) && x }, 15000)
      ok(/^Setting up · 0 of 2$/.test(was || ''), 'the top bar: Setting up · 0 of 2', await chip(h.p))
      // They arrive: the developer tools, and icalBuddy (which sees the calendar).
      installDevTools(had.bin)
      had.program('icalBuddy', 'console.log(\'• Work\')\n')
      ok(!!(await until(async () => { const x = await had.api('/setup/plan'); return x.items.every((i) => i.state === 'done') && x }, 30000)), 'all of it in: everything is Ready', states(await had.api('/setup/plan')))
      ok(!!was && !!(await until(async () => !(await h.p.$('.setup-chip')), 15000)), 'and the top bar\'s Setting up goes by itself', await chip(h.p))
      ok(!!(await until(async () => !((await had.api('/fleet')).tabs || []).some((x) => x.label === 'Set up Bridge AI'), 20000)), 'as does the terminal tab, once it\'s done')
      await shot(h.p, `${tag}setup-all-have-done`)
    } else {
      // Elsewhere that's everything there is.
      ok(/Everything Bridge AI uses is already set up here\./.test(await h.p.innerText('#st-setup .sa-all').catch(() => '')) && !(await button(h.p).count()), 'with Node.js and the speech model here, the list says everything is already set up, with nothing to press', await h.p.innerText('#st-setup').catch(() => ''))
      ok(hadInstalls().length === 0, 'nothing installed in a terminal', hadInstalls())
      await shot(h.p, `${tag}setup-all-have`)
    }
    ok(!(await had.api('/tools/node')).job, 'no Node.js is downloaded')
    ok(!models.asked.length, 'nor the speech model', models.asked)
    ok(h.errors.length === 0, 'no page errors', h.errors)
    await h.ctx.close()
  } finally { had.stop(); models.stop() }

  // ---------- a Mac that has the developer tools ----------
  if (IS_MAC) {
    const tools = await startKit('setup-all-tools', { env: ({ bin }) => { devToolsStandIn(bin, { tools: true }); return {} } })
    try {
      const x = await tools.api('/setup/plan')
      ok(!ids(x).includes('devtools'), 'a Mac with Apple\'s developer tools: they aren\'t offered', ids(x))
    } finally { tools.stop() }
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
