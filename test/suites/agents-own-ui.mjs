// Settings › Agents & Models › Agents › Your Own Agents in the app, on a computer's screen and on a
// phone's (src/components/settings/OwnAgents.jsx), with a stand-in agent CLI, never a real one: found
// by ⌘K and opened at it; Add Your Own says what's wrong with a command as it's typed (a shell's &&),
// with Add off until it's right; how it will start, and start again, shown before it's added; added, it
// says it's ready and where it was found, and it's offered in New Agent (on a phone, Agents › New ›
// More options); one whose program isn't there is saved saying where Bridge AI looked, its row Not
// found with why; changed in place; taken out after Remove's second tap. On a phone every field is
// 16 px or more and nothing is wider than the screen. Back Up & Move lists them as a part of its own.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, phoneFaults, IS_WIN } from '../lib/harness.mjs'
import { openPicker, pickerSides } from '../lib/picker.mjs'

const { ok, done } = checks('agents-own-ui')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const STAND_IN = 'require("node:fs").appendFileSync(require("node:path").join(require("node:os").homedir(), "myagent.log"), JSON.stringify(process.argv.slice(2)) + "\\n"); setInterval(() => {}, 1000)'

const kit = await startKit('agents-own-ui')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const program = kit.program('myagent', STAND_IN)
const openAt = (p, section) => p.evaluate((s) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: s } })), section)
const sec = (p) => p.locator('.modal.settings [data-setting="own-agents"]')
try {
  await kit.api('/setup', { name: 'Tester' })
  for (const phone of [false, true]) {
    const t = phone ? 'phone' : 'desktop'
    const name = phone ? 'Phone Agent' : 'Desk Agent'
    const kind = phone ? 'custom-phone-agent' : 'custom-desk-agent'
    await part(t, async () => {
      const { ctx, p, errors } = await page(b, kit.url, { phone })
      await p.waitForSelector(phone ? '.tabbar [role="tab"]' : '.rail, .sidebar, .app', { timeout: 20000 })
      if (!phone) {
        // ⌘K finds it, and opens Settings at it.
        await p.keyboard.press('ControlOrMeta+k')
        await p.locator('.palette input').fill('your own agents')
        const item = p.locator('.pal-item', { hasText: 'Your Own Agents' }).first()
        ok(await item.waitFor({ timeout: 6000 }).then(() => true, () => false), `${t}: ⌘K finds Your Own Agents`)
        await item.click()
      } else await openAt(p, 'own-agents')
      await sec(p).waitFor({ timeout: 10000 })
      ok(/Your Own Agents/.test(await sec(p).innerText()), `${t}: Settings opens at Your Own Agents, in Agents & Models › Agents`)
      await sec(p).locator('button', { hasText: 'Add Your Own' }).click()
      const form = sec(p).locator('form.own-form')
      await form.locator('input[aria-label="Name"]').fill(name)
      await form.locator('input[aria-label="Command"]').fill('myagent && rm -rf ~')
      const add = form.locator('button[type=submit]')
      ok(/"&" can't be in the command/.test(await form.locator('.own-problem').innerText().catch(() => '')) && await add.isDisabled(), `${t}: a command with a shell's && says why it can't be, with Add off`, await form.innerText())
      await form.locator('input[aria-label="Command"]').fill('myagent --tui')
      await form.locator('[role="radio"]', { hasText: 'After a flag' }).click()
      await form.locator('input[aria-label="The flag"]').fill('-p')
      await form.locator('input[aria-label="Resume"]').fill('--continue')
      const preview = await form.locator('.own-preview').innerText()
      ok(/Starts as\s*myagent --tui -p 'Fix the login page'/.test(preview) && /Starts again as\s*myagent --tui --continue/.test(preview) && !(await add.isDisabled()), `${t}: how it will start, and start again after a restart, shown before it's added`, preview)
      if (phone) {
        const small = await form.evaluate((el) => [...el.querySelectorAll('input')].filter((e) => e.getBoundingClientRect().width > 0 && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.getAttribute('aria-label')))
        ok(!small.length, `${t}: every field at 16 px or more (iOS zooms into a smaller one)`, small)
        const f = await phoneFaults(p, '.modal.settings [data-setting="own-agents"]')
        ok(!Object.keys(f).length, `${t}: nothing in it wider than the screen, cut off, covered or smaller than a whole 40 px target`, f)
      }
      await shot(p, `${tag}agents-own-ui-${t}-form`)
      await add.click()
      const note = sec(p).locator('.st-note.ok')
      ok(await note.waitFor({ timeout: 8000 }).then(() => true, () => false) && (await note.innerText()).includes(`${name} is ready, found at ${program}`), `${t}: added, it says it's ready and where it was found`, await sec(p).innerText())
      const row = sec(p).locator(`[data-own="${kind}"]`)
      ok(/Found/.test(await row.innerText()) && /myagent --tui/.test(await row.innerText()) && /First message after -p/.test(await row.innerText()) && /resumes with --continue/.test(await row.innerText()), `${t}: its row: found, its command, how its first message goes in and how it resumes`, await row.innerText())
      // One whose program isn't there: saved, saying where Bridge AI looked.
      await sec(p).locator('button', { hasText: 'Add Your Own' }).click()
      await form.locator('input[aria-label="Name"]').fill(`${name} Ghost`)
      await form.locator('input[aria-label="Command"]').fill('/nowhere/ghost')
      await form.locator('button[type=submit]').click()
      const warn = sec(p).locator('.st-note.warn')
      ok(await warn.waitFor({ timeout: 8000 }).then(() => true, () => false) && /can't start yet: Bridge AI looked for \/nowhere\/ghost, and there's nothing there/.test(await warn.innerText()), `${t}: one whose program isn't there is saved, saying where Bridge AI looked`, await sec(p).innerText())
      const ghost = sec(p).locator(`[data-own="${kind}-ghost"]`)
      ok(/Not found/.test(await ghost.innerText()) && /nothing there/.test(await ghost.locator('.own-why').innerText()), `${t}: its row says Not found, and why`, await ghost.innerText())
      // Changed in place: its first message typed in now.
      await row.locator('button', { hasText: 'Change' }).click()
      const edit = sec(p).locator('.own-editing form')
      await edit.locator('[role="radio"]', { hasText: 'Typed in once it starts' }).click()
      await edit.locator('button[type=submit]').click()
      ok(!!(await until(async () => /First message typed in/.test(await sec(p).locator(`[data-own="${kind}"]`).innerText().catch(() => '')), 8000)), `${t}: changed in place`)
      // Taken out: a second tap, as nothing undoes it.
      await ghost.locator(`button[aria-label="Remove ${name} Ghost"]`).click()
      await ghost.locator('button', { hasText: `Remove ${name} Ghost` }).click()
      ok(!!(await until(async () => !(await sec(p).locator(`[data-own="${kind}-ghost"]`).count()), 8000)), `${t}: taken out after Remove's second tap`)
      if (phone) {
        const f = await phoneFaults(p, '.modal.settings [data-setting="own-agents"]')
        ok(!Object.keys(f).length, `${t}: its list, nothing wider than the screen, cut off, covered or too small to tap`, f)
      }
      await shot(p, `${tag}agents-own-ui-${t}-list`)
      // New Agent offers it, among the built-in ones.
      if (phone) {
        await p.keyboard.press('Escape').catch(() => {})
        const agents = p.locator('.tabbar [role="tab"]', { has: p.locator('.tab-label', { hasText: /^Agents$/ }) })
        await agents.click(); await agents.click()
        await p.locator('.m-body button:visible', { hasText: 'New' }).first().click()
        await p.locator('.m-body button:visible, .m-body a:visible', { hasText: 'More options' }).first().click()
      } else {
        await p.keyboard.press('Escape')
        await p.keyboard.press('ControlOrMeta+k')
        await p.locator('.palette input').fill('New agent with all the options')
        await p.locator('.pal-item', { hasText: 'New agent with all the options' }).first().click()
      }
      await p.locator('.modal.new-agent').waitFor({ timeout: 8000 })
      const project = p.locator('.na-mode button', { hasText: 'In a project folder' })
      if (await project.count()) await project.click()
      await openPicker(p, p.locator('.na-pick-btn'))
      ok(await p.locator('.mpk').getByRole('tab', { name }).first().waitFor({ timeout: 8000 }).then(() => true, () => false), `${t}: New Agent offers it`, await pickerSides(p))
      await shot(p, `${tag}agents-own-ui-${t}-new-agent`)
      ok(errors.length === 0, `${t}: no page errors`, errors)
      await ctx.close()
    })
  }
  await part('back up', async () => {
    const { ctx, p, errors } = await page(b, kit.url)
    const PASS = 'a long passphrase'
    const file = await kit.api('/backup/file', { passphrase: PASS })
    const f = path.join(kit.dir, 'own.bridge-backup')
    fs.writeFileSync(f, JSON.stringify(file))
    await kit.api('/agents/own/custom-desk-agent', null, 'DELETE')
    await openAt(p, 'backup')
    const bk = p.locator('.modal.settings [data-setting="backup"]')
    await bk.waitFor({ timeout: 10000 })
    await bk.locator('input[type="file"]').setInputFiles(f)
    await bk.locator('input[aria-label="Its passphrase"]').fill(PASS)
    await bk.locator('button', { hasText: /^\s*Open$/ }).click()
    const box = bk.locator('.bk-part[data-part="agents"]')
    await box.waitFor({ timeout: 30000 })
    const unticked = !(await box.locator('input').isChecked())
    await box.locator('input').check()
    const listed = await p.locator('[data-own-agent="Desk Agent"]').innerText()
    ok(unticked && /Your Own Agents/.test(await box.innerText()) && /runs myagent/.test(listed), 'Back Up & Move: from a file, Your Own Agents is a part of its own, off until ticked, each with its command', { unticked, listed })
    ok(errors.length === 0, 'back up: no page errors', errors)
    await ctx.close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
void IS_WIN
process.exit(done().fail ? 1 : 0)
