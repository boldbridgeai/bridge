// Long names on a phone (a field report, 22 Dec: a long file name ran off the screen and was cut
// mid-letter). Every screen that shows a name is opened on a phone, in light and dark, with names of
// about 80 letters and no spaces, and a long folder path: an agent and its folder line, its space and
// its folder's project, this computer and another linked one (the top bar's picker and Devices), a
// meeting and the person in it (Meetings, the meeting, People and the person's page), a Studio doc,
// a bot, the Chief of Staff's task, Home, Files' rows, New agent, Search's results, Settings' rows that
// show a name or a path, Needs You's cards and More's list; then the computer's sidebar. On each, with
// one check (fits, below), the same everywhere:
// - nothing's box goes past the screen's left or right edge, and the page is no wider than the screen;
// - words cut short on one line end in "…" (their own text-overflow: ellipsis), never mid-letter, and
//   never spill out of the box they're in.
// What's wrong is named by its selector and words. A picture of each screen in light and dark.
import fs from 'node:fs'
import path from 'node:path'
import { TEST, startKit, checks, until, sleep, browser, page, shot, reachPlace, showView } from '../lib/harness.mjs'

const { ok, done } = checks('phone-long-names')

// Made-up names, each a run of words with no spaces, so nothing can wrap them at a space.
const AGENT = 'Quarterly_Stock_Count_Helper_For_The_Regional_Distribution_Centre_Ledger_Team'
const SPACE = 'Seasonal_Inventory_Planning_And_Supplier_Delivery_Schedules_For_Every_Region'
const FOLDER = 'seasonal-inventory-planning-workbench-for-every-regional-distribution-centre'
const FILE = 'Regional_Centre_Stock_Count_Reconciliation_Final_Draft_With_Every_Change_v12.md'
const MEETING = 'Weekly_Cross_Team_Inventory_Planning_And_Supplier_Delivery_Schedule_Review_Call'
// (A person's name is a first name and one long one: People leaves out a name of more than five words.)
const PERSON = 'Rosalind Quillberrywhistletonmarchbankfernsworthlemonbridgeoakhavenstoneleigh'
const DRIVE = 'Seasonal_Inventory_Archive_Drive_For_Every_Region_And_Warehouse'
const HERE = 'Workstation_In_The_Back_Office_With_A_Long_Name_That_Runs_On' // (60, the most it keeps)
const OTHER = 'Second_Computer_With_A_Name_Far_Too_Long_For_A_Phone_Screen_To_Show_In_Full'
const BOT = 'Front_Desk_Helper_Bot_That_Answers_Questions_About_Deliveries_And_Opening_Hours'
const TASK = 'Collect_The_Signed_Delivery_Notes_From_Every_Regional_Centre_Before_Friday_Noon'
const DOC = 'Supplier_Onboarding_Checklist_And_Delivery_Schedule_Notes_For_The_Next_Quarter.md'
const DOCS = 'Shared_Planning_Documents_For_The_Operations_Team_And_Their_Regional_Partners'

// What's wrong with long names within scopes (CSS selectors; each that's there is looked in):
// - past: shown (not wholly cut away by a box it's in), its box past the screen's left or right edge.
//   In a strip that scrolls sideways it scrolls into view, so there only one wider than the strip is
//   wrong. A box in a line of words is as wide as all of them, so it's left to cut, below.
// - cut: words cut by their box or a box around it (scrollWidth over clientWidth, or past its side),
//   not ending in "…": the box with the words has no text-overflow: ellipsis, or it's a flex or grid
//   box, where ellipsis doesn't reach bare words.
// - spill: words on one line past the box they're in, with nothing cutting them, over what's beside it.
// Each as 'selector "its words" how'. wider: how far the page is wider than the screen.
const fits = (p, scopes) => p.evaluate((scopes) => {
  const W = document.documentElement.clientWidth
  const out = { wider: document.documentElement.scrollWidth - W, past: [], cut: [], spill: [] }
  const sel = (e) => {
    const cls = String(e.className?.baseVal ?? e.className ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((c) => `.${c}`).join('')
    const up = e.parentElement && e.parentElement !== document.body ? String(e.parentElement.className?.baseVal ?? e.parentElement.className ?? '').split(/\s+/).filter(Boolean)[0] : ''
    return `${up ? `.${up} > ` : ''}${e.tagName.toLowerCase()}${cls}`
  }
  const words = (e) => `"${(e.innerText || e.textContent || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 36)}"`
  const hidden = (e) => {
    for (let x = e; x && x !== document.documentElement; x = x.parentElement) {
      const c = getComputedStyle(x)
      if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity === 0) return true
      if (x.matches('details:not([open]) > :not(summary)')) return true
    }
    return false
  }
  // A strip that scrolls sideways (a row of chips or keys): overflow-x scrolls, and it's a row that
  // doesn't wrap, or it doesn't scroll up and down. (A panel that scrolls up and down scrolls sideways
  // too, as overflow-y makes overflow-x scroll, but nothing should be past its side.)
  const sideways = (c) => /(auto|scroll)/.test(c.overflowX) && (/(hidden|clip)/.test(c.overflowY) || (/flex/.test(c.display) && c.flexDirection.startsWith('row') && c.flexWrap === 'nowrap'))
  const cuts = (c) => /(hidden|clip)/.test(c.overflowX)
  const roots = scopes.flatMap((s) => [...document.querySelectorAll(s)])
  const seen = new Set()
  for (const root of roots) {
    for (const e of [root, ...root.querySelectorAll('*')]) {
      if (seen.has(e)) continue
      seen.add(e)
      const r = e.getBoundingClientRect()
      if (r.width < 2 || r.height < 2 || hidden(e)) continue
      const c = getComputedStyle(e)
      // What's shown of it: its box cut by each box around it that cuts or scrolls sideways. Nothing
      // shown, nothing to see. In a strip, it scrolls into view, so only one wider than the strip is wrong.
      let left = r.left, right = r.right, strip = null
      for (let x = e.parentElement; x && x !== document.documentElement; x = x.parentElement) {
        const cx = getComputedStyle(x)
        if (cuts(cx) || sideways(cx)) {
          const q = x.getBoundingClientRect()
          left = Math.max(left, q.left); right = Math.min(right, q.right)
          if (sideways(cx)) strip ||= x
        }
      }
      if (right - left < 1) continue
      // (A box in a line of words is as wide as all of them: whether they show is for below.)
      if (c.display !== 'inline') {
        if (strip) { if (r.width > strip.clientWidth + 1) out.past.push(`${sel(e)} ${words(e)} wider than the strip it's in (${Math.round(r.width)} of ${strip.clientWidth} px)`) }
        else if (r.left < -1 || r.right > W + 1) out.past.push(`${sel(e)} ${words(e)} ${Math.round(r.left)}..${Math.round(r.right)}`)
      }
      // Its own words: each line of them, and how far they reach.
      const texts = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim())
      if (!texts.length || /^(INPUT|TEXTAREA|SELECT|OPTION)$/.test(e.tagName)) continue
      let reach = -Infinity, from = Infinity, lines = new Set()
      for (const n of texts) {
        const range = document.createRange()
        range.selectNodeContents(n)
        for (const q of range.getClientRects()) if (q.width) { reach = Math.max(reach, q.right); from = Math.min(from, q.left); lines.add(Math.round(q.top)) }
      }
      if (reach === -Infinity) continue
      // The box that shows them: the first, from its own out, that's not inline.
      let box = e
      while (box && /^(inline|contents)$/.test(getComputedStyle(box).display) && box.parentElement) box = box.parentElement
      const b = box.getBoundingClientRect()
      const bc = getComputedStyle(box)
      // What cuts them: the box itself, or the first box around it that does, up to a strip that scrolls.
      let cutter = null
      for (let x = box; x && x !== document.documentElement; x = x.parentElement) {
        const cx = getComputedStyle(x)
        if (sideways(cx)) break
        if (cuts(cx)) { cutter = x; break }
      }
      const over = reach - b.right
      const clipped = cutter ? reach - cutter.getBoundingClientRect().right > 1 || from < cutter.getBoundingClientRect().left - 1 : false
      if (cutter && clipped) {
        const flexy = /(flex|grid)/.test(bc.display)
        const ellipsis = cutter === box && bc.textOverflow === 'ellipsis' && !flexy
        if (!ellipsis) out.cut.push(`${sel(box)} ${words(box)} cut by ${cutter === box ? 'itself' : sel(cutter)}${flexy && cutter === box ? ' (a flex or grid box: its … doesn\'t reach bare words)' : bc.textOverflow !== 'ellipsis' ? ' with no "…"' : ''}`)
      } else if (!cutter && over > 1 && lines.size === 1 && box.scrollWidth > box.clientWidth + 1) {
        out.spill.push(`${sel(box)} ${words(box)} +${Math.round(over)}px`)
      }
      // (The rule as said: words on one line wider than their box end in "…".)
      if (box === e && lines.size === 1 && cuts(c) && e.scrollWidth > e.clientWidth + 1 && c.textOverflow !== 'ellipsis' && !out.cut.some((x) => x.startsWith(sel(e)))) out.cut.push(`${sel(e)} ${words(e)} wider than its box, with no "…"`)
    }
  }
  for (const k of ['past', 'cut', 'spill']) out[k] = [...new Set(out[k])].slice(0, 12)
  return Object.fromEntries(Object.entries(out).filter(([k, v]) => (k === 'wider' ? v > 1 : v.length)))
}, scopes)

const kit = await startKit('phone-long-names', {
  config: { meetings: { insights: true } },
  env: ({ data }) => { // (and a drive to back up to, with a long name)
    const vols = path.join(path.dirname(data), 'Volumes')
    fs.mkdirSync(path.join(vols, DRIVE), { recursive: true })
    return { BRIDGE_COMPUTER_NAME: HERE, BRIDGE_VOLUMES: vols }
  },
})
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/settings', { home: { on: true } }, 'PATCH')
  // ---------- the names ----------
  // Another computer, linked and offline (its relay is nowhere).
  fs.writeFileSync(path.join(kit.data, 'machines.json'), JSON.stringify({ machines: [{ id: 'm-long', name: OTHER, relay: 'http://127.0.0.1:9', state: 'linked', os: 'linux', addedAt: new Date().toISOString(), lastSeen: new Date(Date.now() - 3600e3).toISOString() }] }))
  // A meeting with a person in it, done (there as it starts, so People has them).
  const day = new Date(Date.now() - 3600e3)
  const mid = `${day.toISOString().slice(0, 10)}-long`
  const md = path.join(kit.data, 'meetings', mid)
  fs.mkdirSync(md, { recursive: true })
  fs.writeFileSync(path.join(md, 'meeting.json'), JSON.stringify({ id: mid, title: MEETING, startedAt: day.toISOString(), endedAt: new Date(day.getTime() + 1800e3).toISOString(), status: 'done', seconds: 1800, kind: 'general', call: 'off', event: { title: MEETING, attendees: [PERSON, 'Tester'] } }))
  fs.writeFileSync(path.join(md, 'summary.md'), `# ${MEETING}\n\n## Summary\n\nThe delivery schedule.\n\n## Action items\n\n- [ ] ${PERSON}: send ${FILE}\n`)
  await kit.restart()
  // An agent asking for permission (so it's in Needs You), in a long path, in a space of its own.
  const work = path.join(kit.home, 'Operations', 'Planning', FOLDER)
  fs.mkdirSync(work, { recursive: true })
  fs.writeFileSync(path.join(work, FILE), '# Stock count\n')
  fs.writeFileSync(path.join(work, 'notes.md'), '# Notes\n')
  await kit.api('/projects', { path: work })
  ok((await kit.api('/agents/catalog')).some((a) => a.kind === 'claude' && a.installed), 'the stand-in Claude Code is found')
  const agent = await kit.api('/agents/launch', { kind: 'claude', cwd: work, label: AGENT, newSpace: SPACE, prompt: 'ask npm run deploy' })
  ok(!!agent.paneId, 'an agent starts, with a long name in a long path', agent)
  // A bot, a task waiting on you, and a Studio doc in a folder with a long name.
  await kit.api('/bots', { name: BOT, description: 'Answers questions about deliveries' })
  const task = (await kit.api('/chief/tasks', { title: TASK })).item
  await kit.api(`/chief/tasks/${task.id}`, { status: 'waiting', needs: `Which of ${PERSON} or the team sends it?` }, 'PATCH')
  const docs = path.join(kit.home, 'Documents', DOCS)
  fs.mkdirSync(docs, { recursive: true })
  fs.writeFileSync(path.join(docs, DOC), '# Supplier onboarding\n\nThe checklist.\n')
  const place = (await kit.api('/places', { path: docs })).place
  await kit.api(`/studio/open?root=${encodeURIComponent(`place:${place.id}`)}&path=${encodeURIComponent(DOC)}`)
  ok(!!(await until(async () => (await kit.api('/needs-you')).items?.some((i) => i.paneId === agent.paneId), 30000, 500)), 'the agent waits on you')
  // The Chief of Staff, running, for its tasks.
  const chief = (await kit.api('/chief/launch', {})).paneId
  ok(!!chief, 'the Chief of Staff starts', chief)

  for (const look of [{ mode: 'light', theme: 'sky' }, { mode: 'dark', theme: 'midnight' }]) {
    const t = look.mode
    const { ctx, p, errors } = await page(b, kit.url, { ...look, phone: true })
    await p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    await sleep(800)
    // One screen: the check, within the screen's main area (and the top bar, which names the computer).
    const screen = async (name, scopes = ['header.topbar', '#m-panel']) => {
      await sleep(700)
      const f = await fits(p, scopes)
      ok(!Object.keys(f).length, `${t}: ${name}: within the screen, and a name cut short ends in "…"`, f)
      await shot(p, `${tag}phone-long-names-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${t}`)
      return f
    }
    const tap = (loc) => loc.first().click({ timeout: 8000 }).catch(() => {})
    const shows = (loc, ms = 10000) => loc.first().waitFor({ timeout: ms }).then(() => true, () => false)

    // Home: the agent waiting, the task, the meeting.
    await reachPlace(p, 'home')
    ok(await shows(p.locator('#m-panel', { hasText: AGENT.slice(0, 30) })), `${t}: Home names the agent`)
    await screen('Home')
    // Needs You: the agent's card and the task's.
    await reachPlace(p, 'needs')
    ok(await shows(p.locator('.ny-item', { hasText: AGENT.slice(0, 30) })), `${t}: Needs You has the agent's card`)
    await screen('Needs You')
    // Agents: its space and the agent's tile.
    await reachPlace(p, 'agents')
    ok(await shows(p.locator('#m-panel', { hasText: SPACE.slice(0, 30) })), `${t}: Agents names the space`)
    await screen('Agents')
    // The agent: its name and folder over Chat, and Files' rows.
    await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), agent.paneId)
    ok(await shows(p.locator('#m-panel .console')), `${t}: the agent opens`)
    await screen('Agent')
    await showView(p, agent.paneId, 'files')
    ok(await shows(p.locator('#m-panel', { hasText: FILE.slice(0, 30) })), `${t}: Files lists the long file name`)
    await screen('Files')
    // New agent: the project picked, by its folder's name.
    await reachPlace(p, 'agents')
    await tap(p.locator('.m-body button:visible', { hasText: 'New' }))
    await screen('New agent')
    // The top bar's computers.
    await reachPlace(p, 'agents')
    await tap(p.locator('header.topbar .mc-chip'))
    ok(await shows(p.locator('.mc-menu', { hasText: OTHER.slice(0, 30) })), `${t}: the top bar's menu lists the other computer`)
    await screen('Computer picker', ['header.topbar', '.mc-menu'])
    await p.keyboard.press('Escape')
    await tap(p.locator('header.topbar .mc-chip[aria-expanded="true"]'))
    // Devices: this computer and the other.
    await reachPlace(p, 'devices')
    ok(await shows(p.locator('#m-panel', { hasText: OTHER.slice(0, 30) })), `${t}: Devices lists the other computer`)
    await screen('Devices')
    // Meetings, the meeting, People and the person.
    await reachPlace(p, 'meetings')
    ok(await shows(p.locator('.m-meetings', { hasText: MEETING.slice(0, 30) })), `${t}: Meetings lists the meeting`)
    await screen('Meetings')
    await tap(p.locator('.mt-row', { hasText: MEETING.slice(0, 30) }))
    ok(await shows(p.locator('#m-panel', { hasText: 'The delivery schedule' })), `${t}: the meeting opens`)
    await screen('Meeting')
    await reachPlace(p, 'meetings')
    await reachPlace(p, 'meetings')
    await tap(p.locator('.m-meetings button:visible, .m-meetings [role=tab]:visible', { hasText: /^People$/ }))
    ok(await shows(p.locator('.m-meetings', { hasText: PERSON.slice(0, 30) })), `${t}: People lists the person`)
    await screen('People')
    await tap(p.locator('.m-meetings button:visible, .m-meetings a:visible', { hasText: PERSON.slice(0, 30) }))
    ok(await shows(p.locator('.mi-phead h3', { hasText: PERSON.slice(0, 30) })), `${t}: the person's page opens`)
    await screen('Person')
    // Studio: the doc and its folder, then the doc.
    await reachPlace(p, 'studio')
    ok(await shows(p.locator('#m-panel', { hasText: DOC.slice(0, 30) })), `${t}: Studio lists the doc`)
    await screen('Studio')
    await tap(p.locator('#m-panel button:visible, #m-panel a:visible, #m-panel [role=row]:visible', { hasText: DOC.slice(0, 30) }))
    ok(await shows(p.locator('#m-panel', { hasText: 'The checklist.' })), `${t}: the doc opens`)
    await screen('Studio doc')
    // Bots: the list, and the bot.
    await reachPlace(p, 'bots')
    ok(await shows(p.locator('#m-panel', { hasText: BOT.slice(0, 30) })), `${t}: Bots lists the bot`)
    await screen('Bots')
    await tap(p.locator('#m-panel button:visible, #m-panel a:visible', { hasText: BOT.slice(0, 30) }))
    ok(await shows(p.locator('#m-panel button:visible, #m-panel a:visible', { hasText: /^‹?\s*Bots$/ })), `${t}: the bot opens`)
    await screen('Bot')
    // Search: what it finds for part of the names.
    await p.locator('.search-btn').click()
    await p.locator('.palette input').fill('Supplier')
    ok(await shows(p.locator('.pal-item', { hasText: /Supplier/ })), `${t}: Search finds the long names`)
    await screen('Search', ['.palette'])
    await p.keyboard.press('Escape')
    // The Chief of Staff: its tasks over Chat, and its board.
    await reachPlace(p, 'mate')
    ok(await shows(p.locator('#m-panel', { hasText: TASK.slice(0, 30) })), `${t}: the Chief of Staff lists the task`)
    await screen('Chief')
    await showView(p, chief, 'tasks')
    await screen('Chief tasks')
    // Settings: its list, and the sections that show a name or a path.
    await reachPlace(p, 'settings')
    await reachPlace(p, 'settings')
    await screen('Settings')
    for (const name of ['About & Updates', 'Back Up & Move', 'Studio', 'You']) {
      await reachPlace(p, 'settings')
      await reachPlace(p, 'settings')
      await tap(p.locator('.m-body .modal.settings .st-list-row', { has: p.locator('b', { hasText: name }) }))
      if (name === 'Back Up & Move') ok(await shows(p.locator('.bkf-place', { hasText: DRIVE.slice(0, 30) })), `${t}: Back Up & Move offers the drive with a long name`)
      await screen(`Settings ${name}`)
    }
    // More's list.
    await p.locator('.tabbar [role="tab"][data-tab="more"]').click()
    await shows(p.locator('.more-sheet .more-item'))
    await screen('More', ['.more-sheet'])
    await p.keyboard.press('Escape')
    ok(errors.length === 0, `${t}: no page errors`, errors)
    await ctx.close()

    // The computer's sidebar: the space and the agent, each ending in "…".
    const desk = await page(b, kit.url, look)
    await desk.p.waitForSelector('nav.rail', { timeout: 20000 })
    ok(!!(await until(() => desk.p.locator('nav.rail', { hasText: SPACE.slice(0, 20) }).count(), 10000)), `${t}: the sidebar names the space`)
    await sleep(700)
    const f = await fits(desk.p, ['nav.rail'])
    ok(!Object.keys(f).length, `${t}: the sidebar on a computer: within it, and a name cut short ends in "…"`, f)
    await shot(desk.p, `${tag}phone-long-names-sidebar-${t}`)
    ok(desk.errors.length === 0, `${t}: no page errors on the computer`, desk.errors)
    await desk.ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
