// Insights' findings (src/components/insights/Report.jsx on Overview, Findings.jsx on Meetings): each button
// pressed, to where it ends, in the browser named by BRIDGE_TEST_BROWSER, on a computer and on a phone's
// screen. On two of the months made up in test/lib/histories.mjs, whose findings between them have every
// button there is (a written report's own: insights-write.mjs):
//   Prompts to Try, each Start an Agent; Worth Trying's Carry On in a New One: New Agent, in that project,
//     its first message written; the first one started. On a phone a prompt opens on a tap first.
//   Rules to Add, Add: the rule to change first, where it goes said, kept there, and nothing told of it
//     again. A folder that isn't a project: that it's added is said before.  Change: that rule edited in place.
//   Set Up the Handoff: Settings, at it.  Set One Up for Tonight: New Routine filled in, added.
//   Hand It to an Agent: that item's own form, an agent started on it, and it's off the page.
//   Write to someone: an email to them, about it.  Choose What to Hand On: your to-dos in Meetings.
//   Share: none of what was found is on the picture, whatever's ticked.
//   Not Now, the conversations a mistake is shown with, and what's drawn: each opens what it stands for.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, until, browser, page, shot, phoneFaults, tapPlace, withoutCutOff, noServiceWorker, testClock, asPerson, TEST } from '../lib/harness.mjs'
import * as people from '../lib/histories.mjs'

const { ok, done } = checks('insights-do')
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-16 15:40')
people.from(+clock.at)
const PART = process.env.BRIDGE_TEST_PART || ''
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const before = async (ctx) => { await clock.install(ctx); await noServiceWorker(ctx) }

// Each project a Git repository of its own: an agent's own copy is made from the one around its folder.
const repos = (all) => {
  for (const d of fs.readdirSync(all)) {
    for (const a of [['init', '-q', '-b', 'main'], ['-c', 'user.name=Tester', '-c', 'user.email=tester@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=', 'commit', '-q', '--allow-empty', '-m', 'Start']]) {
      const g = spawnSync('git', a, { cwd: path.join(all, d), encoding: 'utf8' })
      if (g.status) throw new Error(`git ${a[0]} in ${d}: ${g.stderr}`)
    }
  }
}

for (const who of ['heavy', 'many']) for (const phone of [false, true]) {
  const where = phone ? 'phone' : 'computer'
  if (PART && !PART.split(',').some((x) => x === who || x === where)) continue
  let kept
  const kit = await startKit(`insights-do-${who}-${where}`, {
    window: true, config: { meetings: { insights: true } },
    env: ({ home, data }) => { kept = { home, data }; people[who](kept); repos(path.join(home, who === 'heavy' ? 'code' : 'work')); return clock.env },
  })
  const S = (what) => `${who}, ${where}: ${what}`
  try {
    kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
    await kit.api('/agents/catalog')
    const ask = asPerson(kit, { testHeader: true })
    await kit.api('/setup', { name: 'Tester' })
    people[`${who}Meetings`]({ data: kit.data })
    await people[`${who}Rule`](ask, kept)
    const { p, ctx, errors } = await page(b, kit.url, { window: kit.windowSecret, mode: 'light', phone, before })
    const press = async (l) => { await l.scrollIntoViewIfNeeded(); await (phone ? l.tap({ timeout: 10000 }) : l.click({ timeout: 10000 })) }
    const go = async (tab) => {
      const there = async () => {
        if (phone) await tapPlace(p, 'insights')
        else await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } })))
        await p.locator('.ip :is(.rp, .fds, .ustats)').first().waitFor({ timeout: 8000 })
        await press(p.locator(`.ip [data-view="${tab}"]`))
        await until(async () => !(await p.locator('.ip :is(.skeleton-rows, [data-looking])').count()), 20000)
        // (An agent just started is brought to the front once it's there: asked again until this stays.)
        await p.waitForTimeout(1200)
        return await p.locator(`.ip-body[data-tab="${tab}"]`).isVisible()
      }
      await until(() => there().catch(() => false), 90000)
    }
    // Where each one's button is: a section of Overview's report, or its own row on Meetings.
    const PART_OF = { told: 'rule', asked: 'rule', helped: 'rule', clash: 'prompt', wall: 'prompt', start: 'prompt', long: 'try', room: 'try', overnight: 'try' }
    const sel = (id) => (PART_OF[id] ? `.rp [data-${PART_OF[id]}="${id}"]` : `.fds [data-finding="${id}"]`)
    const f = (id) => p.locator(sel(id))
    const wrong = (id) => p.locator(`.rp [data-wrong="${id}"]`)
    const does = (id, what) => f(id).locator(`${PART_OF[id] ? '' : '.fd-acts '}[data-does="${what}"]`)
    const gone = (id) => until(async () => !(await f(id).count()) && !(await wrong(id).count()), 15000)
    const fits = async (sel, name) => { if (!phone) return; const x = await phoneFaults(p, sel); ok(!Object.keys(x).length, S(`${name} fits, with whole targets`), x) }
    const notes = async (dir) => { const { project } = await ask('/memory/projects/at', { paths: [dir] }); return JSON.stringify(Object.values((await ask(`/memory/projects/${project.id}`)).notes).flat().map((n) => n.title)) }
    const work = (name) => path.join(kept.home, who === 'heavy' ? 'code' : 'work', name)
    // New Agent, with this message, there. start: started, and it's there.
    const unfolded = new Set() // (one opened here stays so)
    const newAgent = async (id, says, dir, { start: go = false } = {}) => {
      const fold = f(id).locator('.rp-fold[aria-expanded="false"]')
      ok(await fold.count() === (phone && PART_OF[id] === 'prompt' && !unfolded.has(id) ? 1 : 0), S(`${id}: ${phone && PART_OF[id] === 'prompt' ? 'its prompt is folded to its name' : 'nothing to open first'}`))
      unfolded.add(id)
      if (await fold.count()) { await press(fold); await fits(sel(id), 'the prompt, open') }
      await press(does(id, 'agent'))
      const box = p.locator('.start-box textarea:visible').first()
      await box.waitFor({ timeout: 10000 }).catch(() => {})
      const text = await box.inputValue().catch(() => null)
      const inDir = await p.evaluate((d) => [...document.querySelectorAll('input, select, button')].some((e) => (e.value || e.innerText || '').replace(/^~|…/, '').trim().endsWith(d)), `/${path.basename(dir)}`)
      ok(says.test(text || '') && inDir, S(`${id}: New Agent, in ${path.basename(dir)}, its first message written`), [text?.slice(0, 160), inDir])
      if (id === 'clash') await p.waitForTimeout(350); await shot(p, `${tag}do-${who}-new-agent-${where}`)
      if (!go) { await p.keyboard.press('Escape'); await until(async () => !(await p.locator('.start-box textarea:visible').count()), 8000); return }
      const start = p.locator('button[type="submit"]:visible').filter({ hasText: /^\s*Start agent\s*$/ }).last()
      await until(() => start.isEnabled(), 15000)
      await press(start)
      const a = await until(async () => (await kit.api('/fleet')).agents?.find((x) => String(x.cwd).endsWith(path.basename(dir))), 25000)
      ok(!!a, S(`${id}: Start starts it there`), (await kit.api('/fleet')).agents?.map((x) => x.cwd))
    }
    // The item's own form, filled in with it, and started.
    const handOn = async (id, text, dir) => {
      await press(does(id, 'hand'))
      const form = f(id).locator('.mt-start')
      await form.locator('.mt-start-told').waitFor({ timeout: 15000 })
      await press(form.locator('summary'))
      ok((await form.locator('.mt-start-told textarea').inputValue()).includes(text), S(`${id}: Hand It to an Agent: that item's form, with what it will be told`), await form.innerText())
      const pick = form.locator('select').first()
      const at = await pick.locator('option').evaluateAll((all, d) => all.find((o) => o.value.endsWith(d))?.value, `/${path.basename(dir)}`)
      await pick.selectOption(at)
      await fits(`[data-finding="${id}"]`, 'the item\'s form')
      await p.waitForTimeout(350); await shot(p, `${tag}do-${who}-hand-${where}`)
      await until(() => form.locator('button[type="submit"]').isEnabled(), 15000)
      await press(form.locator('button[type="submit"]'))
      const said = p.locator('.fds [data-started]')
      await said.waitFor({ timeout: 25000 }).catch(() => {})
      ok(new RegExp(`An agent in ${path.basename(dir)} has “${text}[^”]*” now\\.`).test(await said.innerText().catch(() => '')) && await gone(id), S(`${id}: started on it, and it's off the page`), await p.locator('.fds').innerText().then((x) => x.slice(0, 300)))
      const is = (x) => [x.cwd, x.worktree?.repo].some((d) => String(d || '').endsWith(path.basename(dir)))
      ok(!!(await until(async () => (await kit.api('/fleet')).agents?.some(is), 20000)), S(`${id}: the agent is at work in ${path.basename(dir)}`), (await kit.api('/fleet')).agents?.map((x) => [x.cwd, x.worktree?.repo]))
      await press(said.locator('button'))
      ok(!!(await until(async () => !(await p.locator('.ip:visible').count()) && (await p.locator('.composer-stack textarea:visible, .chat-view:visible, .term:visible, .xterm:visible').count()) > 0, 15000)), S(`${id}: Open goes to that agent`))
    }
    const saved = async (want) => { const k = p.locator('.ip :is(.rp, .fds) [data-kept]').first(); await until(async () => want.test(await k.innerText({ timeout: 800 })), 15000); const x = await k.innerText().catch(async () => (await p.locator('.fd-rule .error-text').allInnerTexts()).join() || 'nothing said'); ok(want.test(x), S(`said: ${want.source}`), x) }

    // Each part on its own: one that breaks is said, and the next begins from the page opened afresh.
    const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, S(`${name} broke: ${String(e.message).split('\n').slice(0, 3).join(' | ').slice(0, 300)} (${/insights-do\.mjs:(\d+)/.exec(e.stack)?.[1]})`)); await p.waitForTimeout(350); await shot(p, `${tag}do-broke-${who}-${where}`).catch(() => {}); await p.reload().catch(() => {}) } }
    if (who === 'heavy') {
      await go('overview')
      await part('the conversations', async () => {
        // Two of the conversations it happened in, and one of them opened.
        const rows = wrong('told').locator('.rp-cite')
        ok(await rows.count() === 2, S('a mistake is shown with two of the conversations it happened in'), await wrong('told').innerText())
        await fits('.rp [data-wrong="told"]', 'the mistake')
        const row = rows.first()
        const name = (await row.locator('.rp-from > span:not(.pv-tile)').innerText()).split('\n')[0].trim()
        await press(row)
        const open = await until(async () => (await kit.api('/fleet')).agents?.find((x) => x.sessionId && x.kind === 'claude'), 20000)
        ok(!!open && !!(await until(async () => !(await p.locator('.ip:visible').count()) && (await p.locator('body').innerText()).includes(name) && (await p.locator('.composer-stack textarea:visible, .chat:visible').count()) > 0, 15000)), S('one of them opens, to read or carry on'), [name, open?.sessionId])
        await p.waitForTimeout(350); await shot(p, `${tag}do-heavy-conversation-${where}`)
        await p.reload(); await go('overview')
      })
      await part('Share', async () => {
        // With all there is to tick ticked, nothing of a finding is on the picture.
        await press(p.locator('.ip .in-share-btn'))
        const dlg = p.locator('.ip-modal.ip-share')
        const img = dlg.locator('.ip-card-pic img')
        await img.waitFor({ timeout: 15000 })
        const picks = dlg.locator('input[type="checkbox"]')
        for (let i = 0; i < await picks.count(); i++) if (await picks.nth(i).isEnabled()) await picks.nth(i).check()
        const alt = await until(async () => { const x = await img.getAttribute('alt'); return /harbor/.test(x) && x }, 8000)
        ok(alt && !/index\.js|timeout|commit"|Run the tests|merge conflict|Priya|limit/i.test(`${alt} ${await dlg.innerText()}`), S('Share, with everything ticked: nothing of what was found is on it'), alt)
        await press(dlg.locator('.ip-modal-head button[aria-label="Close"]'))
      })
      await part('a message of your own', async () => {
        // Begun in New Agent before: a finding's message takes its place while it's there, and it's back after.
        const own = async () => { await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-new-agent', { detail: {} }))); const box = p.locator('.start-box textarea:visible').first(); await box.waitFor({ timeout: 10000 }); return box }
        const shut = async () => { await p.keyboard.press('Escape'); await until(async () => !(await p.locator('.start-box textarea:visible').count()), 8000) }
        await (await own()).fill('Look at the footer on small screens')
        await shut()
        await newAgent('wall', /^Agents on this computer keep running into this error: /, work('harbor'))
        ok(await (await own()).inputValue() === 'Look at the footer on small screens', S('a message you had begun in New Agent is back after'), await p.locator('.start-box textarea:visible').first().inputValue())
        await p.locator('.start-box textarea:visible').first().fill('')
        await shut()
      })
      await part('wall', async () => {
        await newAgent('wall', /^Agents on this computer keep running into this error: "[^"]*command not found: timeout"/, work('harbor'))
      })
      await part('told', async () => {
        // A rule: what will be saved and where, changed, kept.
        await press(does('told', 'rule'))
        const form = f('told').locator('.fd-rule')
        ok(/^Goes in harbor's memory, for every agent you start there in Bridge AI\.$/.test((await form.locator('label .small').innerText()).trim()), S('told: where the rule goes is said first'), await form.innerText())
        await fits(sel('told'), 'the rule')
        await p.waitForTimeout(350); await shot(p, `${tag}do-heavy-rule-${where}`)
        await form.locator('textarea').fill('Run the tests before you commit, every time.')
        await press(form.locator('.btn.primary'))
        await saved(/Saved as a rule in harbor: “Run the tests before you commit, every time\.”/)
        ok(await gone('told') && (await notes(work('harbor'))).includes('Run the tests before you commit, every time.'), S('told: it\'s in that project\'s memory, and not told again'))
      })
      await part('Not Now', async () => {
        // Not Now, with what was proposed for it, there after a reload too.
        await press(wrong('wall').locator('[aria-haspopup="menu"]'))
        await press(p.locator('.menu-item:visible, [role="menuitem"]:visible').filter({ hasText: 'Not Now' }).first())
        ok(await gone('wall'), S('Not Now puts it away, and its prompt'))
        await p.reload(); await go('overview')
        ok(!(await f('wall').count()) && !(await wrong('wall').count()) && !(await f('told').count()) && await f('clash').count() === 1, S('and it stays away'), await p.locator('.rp [data-wrong]').evaluateAll((all) => all.map((e) => e.dataset.wrong)))
      })
      await part('clash', async () => {
        await newAgent('clash', /^Split server\/index\.js into smaller files, so several agents can work in this project at once/, work('harbor'), { start: true })
      })
      await part('long', async () => {
        await go('overview')
        await newAgent('long', /^Carry on from an earlier conversation that has grown too long\. It began with: "/, work('harbor'))
      })
      await part('room', async () => {
        await press(does('room', 'handoff'))
        const flow = p.locator('[data-handoff-flow]:visible')
        await flow.waitFor({ timeout: 10000 }).catch(() => {})
        ok(await flow.count() === 1, S('room: Set Up the Handoff opens it in Settings'))
        await p.waitForTimeout(350); await shot(p, `${tag}do-heavy-handoff-${where}`)
        await p.reload()
      })
      await part('yours', async () => {
        await go('meetings')
        ok(await does('yours', 'hand').count() === 1 && !(await does('yours', 'write').count()), S('yours: Hand It to an Agent'))
        await handOn('yours', 'Send Priya the pricing draft', work('harbor'))
      })
    } else {
      await go('overview')
      await part('asked', async () => {
        await press(does('asked', 'rule'))
        const form = f('asked').locator('.fd-rule')
        ok(/^Goes in the memory of (?=.*billing-api)(?=.*web-store)(?=.*mobile-app).+, for every agent you start there in Bridge AI\./.test((await form.locator('label .small').innerText()).trim()), S('asked: asked in three projects, each is named'), await form.innerText())
        await p.waitForTimeout(350); await shot(p, `${tag}do-many-answer-${where}`)
        await press(form.locator('.btn.primary'))
        await saved(/Saved as a rule in .*billing-api.*: “When you would ask "Which branch should I start this from\?", the answer is main: don't stop to ask\.”/)
        const has = await Promise.all(['billing-api', 'web-store', 'mobile-app'].map((x) => notes(work(x))))
        ok(await gone('asked') && has.every((x) => /the answer is main/.test(x)), S('asked: it\'s in the memory of all three, and not told again'), has)
      })
      await part('helped', async () => {
        // A rule that didn't work, changed where it is.
        await press(does('helped', 'rule'))
        const edit = f('helped').locator('.fd-rule')
        ok(await edit.locator('textarea').inputValue() === 'Never push straight to main' && /as it is in web-store's memory now/.test(await edit.innerText()) && !(await edit.locator('.btn.primary').isEnabled()), S('helped: Change opens that rule to edit'), await edit.innerText())
        await fits(sel('helped'), 'the rule to change')
        await p.waitForTimeout(350); await shot(p, `${tag}do-many-change-${where}`)
        await edit.locator('textarea').fill('Work on a branch and open a pull request: main is protected.')
        await press(edit.locator('.btn.primary'))
        await saved(/Changed in web-store: “Work on a branch and open a pull request: main is protected\.”/)
        const now = await notes(work('web-store'))
        ok(await gone('helped') && now.includes('main is protected') && !now.includes('Never push straight to main'), S('helped: that rule is changed, not a second one added'), now)
      })
      await part('overnight', async () => {
        // Tonight.
        await press(does('overnight', 'tonight'))
        const dlg = p.locator('.r-dialog')
        await dlg.waitFor({ timeout: 10000 })
        const box = dlg.locator('textarea').first()
        const is = { name: await dlg.locator('input').first().inputValue(), text: await box.inputValue(), hint: await box.getAttribute('placeholder'), folder: await dlg.locator('label', { hasText: 'Folder' }).locator('input').inputValue(), says: await dlg.innerText(), focus: await box.evaluate((e) => e === document.activeElement) }
        ok(is.text === '' && /^One piece of work with a clear end, that it can check by itself\.$/.test(is.hint) && /Last times: “.+” and “.+”/.test(is.says) && is.folder.endsWith('/work/data-pipeline') && /If it has to ask you something in the night, it waits for you\. It runs again each week at this time/.test(is.says), S('overnight: New Routine, in the project of those nights, empty, with what suits a night'), is)
        ok(phone || is.focus, S('overnight: the cursor is where you write it'))
        await fits('.r-dialog', 'New Routine')
        await p.waitForTimeout(350); await shot(p, `${tag}do-many-tonight-${where}`)
        await box.fill('Backfill November and check the totals')
        await press(dlg.locator('button[type="submit"]'))
        const r = await until(async () => (await kit.api('/routines?refresh=1')).routines?.find((x) => x.command === 'Backfill November and check the totals'), 10000)
        const next = r && Date.parse(r.next?.[0] || 0)
        const tonight = new Date(+clock.at); tonight.setHours(18, 0, 0, 0)
        ok(r && r.cwd.endsWith('work/data-pipeline') && r.auto !== false && next >= +tonight && next < +tonight + 3 * 36e5, S('overnight: added, for this evening'), r && { cwd: r.cwd, schedule: r.schedule, next: r.next })
      })
      await part('start', async () => {
        await p.reload(); await go('overview')
        await newAgent('start', /^Every conversation in this project starts with about \d+K tokens loaded before I type anything\./, work('billing-api'))
      })
      await part('again', async () => {
        await go('meetings')
        // Somebody else's: writing to them first, handing it on beside it.
        const acts = await f('again').locator('.fd-acts [data-does]').evaluateAll((all) => all.map((e) => [e.dataset.does, e.classList.contains('primary'), e.innerText.trim()]))
        ok(acts.length === 2 && acts[0][0] === 'write' && acts[0][1] && /^Write to Lea…$/.test(acts[0][2]) && acts[1][0] === 'hand' && !acts[1][1], S('again: Write to Lea, and Hand It to an Agent beside it'), acts)
        const mail = new URL(await does('again', 'write').getAttribute('href'))
        ok(mail.protocol === 'mailto:' && decodeURIComponent(mail.pathname) === 'lea@example.com' && /Fix the invoice export/.test(mail.searchParams.get('subject')) && /^Hi Lea,\s+On Nov \d+ we said you'd take this on: Fix the invoice export/.test(mail.searchParams.get('body')), S('again: an email to Lea, about it'), mail.href)
        const dan = new URL(await does('promised', 'write').getAttribute('href'))
        ok(decodeURIComponent(dan.pathname) === 'dan@example.com' && /second quote/.test(dan.searchParams.get('body')), S('promised: an email to Dan, about it'), dan.href)
      })
      await part('a meeting', async () => {
        await press(f('again').locator('.evi-chain button').last())
        ok(!!(await until(async () => /Payments sync/.test(await p.locator('.mt-view:visible, .mt-doc:visible, .meetings:visible').first().innerText({ timeout: 800 }).catch(() => '')), 15000)), S('again: a meeting it came up in opens'))
      })
      await part('handed', async () => {
        await go('meetings')
        await press(does('handed', 'todos'))
        ok(!!(await until(async () => /Decide on the second region|Reply to the auditors/.test(await p.locator('body').innerText()) && !(await p.locator('.ip:visible').count()), 15000)), S('handed: Choose What to Hand On opens your to-dos'))
      })
      await part('handing it on', async () => {
        await go('meetings')
        await handOn('again', 'Fix the invoice export', work('billing-api'))
      })
    }
    ok(!withoutCutOff(errors).length, S('no page errors'), errors)
    await ctx.close()
  } catch (e) { ok(false, S(`crashed: ${String(e.stack).split('\n').slice(0, 5).join(' | ')}`)) } finally { await kit.stop?.() }
}
await b.close()
done()
