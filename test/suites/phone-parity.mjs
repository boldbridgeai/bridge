// Everything a computer can open has a way in on a phone. Below is every place the desktop opens
// (the views in tabs, App.jsx VIEWS; ⌘K's actions; Settings' sections; the sidebar's rows and
// tools) with the taps that reach it on a phone, or why a phone has no use for it. This fails when
// the desktop has a place that isn't listed here, so nothing new can ship on the desktop alone: give
// it a phone path (one of the phone's five tabs or a place in More's sheet, src/components/
// PhoneTabs.jsx, or a place reached from one, or Search) and add it here. Each path is then followed
// on a phone, 375 and 430 px wide: every tap is there, and the place opens. The tabs are Today (Home
// turned off; Home with it on), Chief, Agents, Meetings and More, and More's sheet has Tools, Computer
// Use, Studio, Devices, Insights, Open Models, Usage and Settings (and Bots with it on); Computer Use opens its box over the
// page, so it's tapped once. Usage opens from More straight away, not through
// Today, and ⌘K's Show usage and Usage stats and history open it on a phone. Then Whiteboards on the
// phone, in Studio (no Whiteboards place, nor a Dictations one: Dictations is a tab of Meetings; nor
// Folders: Studio's home is your folders): the list, picked in Studio's sidebar, a board opened from
// it (with its way back to Studio), and AI Assist's Draw this; Share Links, a beta feature, on a
// phone as on a computer: its switch at the top of Settings › Devices & Access › Share Links over the
// links, turned on from there, and its switch first in Studio › Shared; a phone that had the old
// Terminals tab open gets Terminals.
//
// Then Settings, as a phone's settings, from More: it opens at the list of every section (a whole
// row each, with its icon and what's in it), a section opens full width under ‹ Settings and its
// name (no close: it's a place, as the others are), and ‹ Settings goes back to the list. Opened at
// a section (a link to it, ⌘K, a link from inside Settings, even to the section it opened at), it
// lands there with ‹ Settings. Nothing wider than the phone, cut off or smaller than a 40 px target. A
// beta feature's section (Bots) is listed, marked Beta, whether it's on or not. On a desktop it's as
// it is there: You, with the sections down the left.
//
// A path is what's tapped, from the tabs: a tab by its name (More, then a place in its sheet by its
// name), then the buttons in it by name. A beta feature's paths (trial: its id) are followed with it
// on, and Home's (trial: 'home', on unless it's turned off) with it on: then Home is the first tab,
// which is checked then too. The rest are followed with Home turned off. One marked mac (Mail, its ⌘K
// actions and Settings › Mail & Calendar) is only there, and followed, on a Mac. "Search › x" types x
// in the top bar's search, which must offer it (for actions rather than places), and with shows,
// opens it there; "More › Settings › x" is Settings from More, then its section x.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, browser, page, shot, phoneFaults, withoutCutOff, ROOT, IS_MAC, listening } from '../lib/harness.mjs'

const { ok, done } = checks('phone-parity')

const PATHS = {
  // The views in tabs (App.jsx VIEWS).
  'view:home': { phone: 'Home', shows: '.hm', trial: 'home' },
  'view:everything': { phone: 'Home › ⋯ › See everything', shows: '.ey', trial: 'home' },
  'view:new': { phone: 'Agents › New', shows: '.home-title' },
  // Meetings, with Dictations a tab of it.
  'view:meetings': { phone: 'Meetings', shows: '.m-meetings' },
  // Studio, its home every file on your computers (Folders until 3.19).
  'view:studio': { phone: 'More › Studio', shows: '.sd-home' },
  'view:map': { phone: 'Agents › ⋯ › Map', shows: '.am' },
  // Tools (on unless turned off in Settings › You or its tile's menu on Home): its page, from More.
  'view:tools': { phone: 'More › Tools', shows: '.tl-page .tl-tile' },
  // Issues: the GitHub issues and pull requests of the repos your agents work in, beside them.
  'view:issues': { phone: 'Agents › ⋯ › Issues', shows: '.issues.phone' },
  // Insights: every session with your coding agents and your week, from More.
  'view:insights': { phone: 'More › Insights', shows: '.ip.phone .ip-body' },
  'view:models': { phone: 'More › Open Models', shows: '.om.phone .om-body' },
  // ⌘K's actions (App.jsx paletteActions).
  'a:homeview': { phone: 'Home', shows: '.hm', trial: 'home' },
  'a:everything': { phone: 'Home › ⋯ › See everything', shows: '.ey', trial: 'home' },
  'a:edithome': { phone: 'Search › Edit Home', trial: 'home' },
  'a:home': { phone: 'Agents › New', shows: '.home-title' },
  'a:new': { phone: 'Agents › New › More options', shows: '.modal.new-agent' },
  'a:record': { phone: 'Meetings', shows: '.m-meetings button:has-text("Start recording")' },
  'a:meetings': { phone: 'Meetings', shows: '.m-meetings' },
  // Transcribe a file: in Meetings' ⋯, which opens the phone's picker (several files at once).
  'a:transcribe': { phone: 'Meetings › ⋯', shows: '.m-meetings .menu-item:has-text("Transcribe a file")' },
  'a:transcribe-folder': { none: 'A phone picks files, not folders: Meetings › Transcribe a file takes several at once' },
  'a:insights': { phone: 'More › Insights', shows: '.ip.phone .pane-head [data-view="meetings"]' },
  'a:people': { phone: 'Meetings › People', shows: '.m-meetings .mi-people' },
  'a:dictations': { phone: 'Meetings › Dictations', shows: '.dc-home, .dc-empty, .dc-body' },
  'a:memory': { phone: 'More › Memory', shows: '.m-meetings .mt-view .mm-page' },
  'a:to-keep': { phone: 'More › To Keep', shows: '.m-meetings .mk-view' },
  // Whiteboards are in Studio (its Files, at Whiteboards).
  'a:boards': { phone: 'More › Studio', shows: '.sd-home' },
  'a:coding-insights': { phone: 'More › Insights', shows: '.ip.phone .ip-body' },
  'a:open-models': { phone: 'More › Open Models', shows: '.om.phone .om-body' },
  'a:studio': { phone: 'More › Studio', shows: '.sd-home' },
  'a:tools': { phone: 'More › Tools', shows: '.tl-page .tl-tile' },
  'a:map': { phone: 'Agents › ⋯ › Map', shows: '.am' },
  // On a phone only: every agent's terminal, live.
  'a:terminals': { phone: 'Search › Terminals', shows: '.m-place .terms' },
  'a:issues': { phone: 'Agents › ⋯ › Issues', shows: '.issues.phone' },
  // (And the top bar's chip, while something waits on you.)
  'a:needs': { phone: 'Search › Needs You', shows: '.m-body > .ny-panel.in-tab' },
  // Focus: the phone's top bar has its button too (focus-mode).
  'a:focus': { phone: 'Search › Turn On Focus' },
  'a:history': { phone: 'Search › Search history and closed agents', shows: '.m-body > .modal.history.in-tab' },
  'a:cloud': { phone: 'Search › New cloud agent' },
  'a:chat': { phone: 'Search › New chat' },
  'a:terminal': { phone: 'Search › New terminal' },
  'a:settings': { phone: 'More › Settings', shows: '.m-body > .modal.settings.in-tab' },
  'a:providers': { phone: 'More › Settings › Agents & Models › Model Providers' },
  'a:accounts': { phone: 'More › Settings › Agents & Models › Model Providers' },
  'a:add-account': { phone: 'Search › Add another account' },
  'a:mcp': { phone: 'More › Settings › Agents & Models › MCP Servers' },
  'a:passit': { phone: 'More › Settings › Devices & Access › Pass It' },
  'a:filemap': { phone: 'More › Studio › File Map' },
  // A beta feature's (Bots): a phone's way to them is More's Bots, its three tabs and New bot.
  'a:bots': { phone: 'More › Bots', shows: '[data-setting="phone-bots"]' },
  'a:new-bot': { phone: 'More › Bots › New bot', shows: '.bp-new [data-setting="bots-chat"]' },
  // The config file is About & Updates', under Advanced.
  'a:config': { phone: 'More › Settings › About & Updates' },
  'a:mate': { phone: 'Chief', shows: '.mate-hero, .console' },
  'a:view': { none: 'The live Herdr view needs a wide screen; a phone has every terminal in Terminals (Search › Terminals)' },
  'a:rail': { none: 'The sidebar is the desktop\'s; on a phone its rows are the tabs and More' },
  // Computer Use: its box (beside the computer's screen in Remote Screen, on a phone through the relay).
  'a:screen-pilot': { phone: 'More › Computer Use', shows: '.sp-panel' },
  'a:appearance': { phone: 'More › Settings › You' },
  'a:topbar': { none: 'What\'s pinned to the desktop\'s top bar; a phone\'s bar keeps to what needs you now, the rest in Today and a line under it' },
  'a:theme': { phone: 'Search › Color mode' },
  'a:ideas': { phone: 'Search › Add an idea' },
  'a:today': { phone: 'Today', shows: '.m-today' },
  'a:cal': { phone: 'Today › Calendar', mac: true }, // the calendar reads macOS Calendar
  'a:mail': { phone: 'Today › Mail', mac: true },
  'a:triage': { phone: 'Search › Triage my inbox', mac: true },
  'a:mail-done': { phone: 'Today › Mail', mac: true },
  'a:mail-later': { phone: 'Today › Mail', mac: true },
  'a:mail-reply': { phone: 'Today › Mail', mac: true },
  'a:mail-keys': { none: 'Keys are for a keyboard; on a phone the open message has Done, Remind me and AI Assist as buttons' },
  'a:markets': { phone: 'Today › Markets' },
  'a:routines': { phone: 'Search › Show routines' },
  'a:new-routine': { phone: 'Search › New routine' },
  'a:usage': { phone: 'More › Usage', shows: '.m-place .ustats' },
  'a:stats': { phone: 'More › Insights', shows: '.m-place .ip' },
  'a:tour': { phone: 'Search › Take the tour' },
  'a:help': { phone: 'Search › Help', shows: '.m-body > .modal.manual.in-tab' },
  // Settings' sections and their tabs (Settings.jsx SECTIONS); a tab's id opens its section at it.
  'settings:you': { phone: 'More › Settings › You' },
  'settings:agents-models': { phone: 'More › Settings › Agents & Models' },
  'settings:agents': { phone: 'More › Settings › Agents & Models › Agents' },
  'settings:providers': { phone: 'More › Settings › Agents & Models › Model Providers' },
  'settings:models': { phone: 'More › Settings › Agents & Models › Which Model Does What' },
  'settings:mcp': { phone: 'More › Settings › Agents & Models › MCP Servers' },
  'settings:meetings-voice': { phone: 'More › Settings › Meetings & Voice' },
  'settings:meetings': { phone: 'More › Settings › Meetings & Voice › Meetings' },
  'settings:dictation': { phone: 'More › Settings › Meetings & Voice › Dictation' },
  // Ask From Any App (a Beta Feature of the desktop app's): its switch, keys and your reminders, there
  // on a phone too, to turn on, and to tick off, put off or delete a reminder away from the computer.
  'settings:ask': { phone: 'More › Settings › Meetings & Voice › Ask From Any App', shows: '.modal.settings .st-tabs [role="tab"]:has-text("Ask From Any App")' },
  'settings:voice': { phone: 'More › Settings › Meetings & Voice › Speech Models' },
  'settings:spoken': { phone: 'More › Settings › Meetings & Voice › Spoken Answers' },
  'settings:mail': { phone: 'More › Settings › Mail & Calendar', mac: true },
  'settings:studio': { phone: 'More › Settings › Studio', shows: '[data-setting="ask-before-signing"]' },
  // A beta feature's section: there, marked Beta, on or off (its switch is in it).
  'settings:bots': { phone: 'More › Settings › Bots' },
  'settings:devices': { phone: 'More › Settings › Devices & Access' },
  'settings:phone': { phone: 'More › Settings › Devices & Access › Phone' },
  'settings:machines': { phone: 'More › Settings › Devices & Access › Computers' },
  'settings:remote': { phone: 'More › Settings › Devices & Access › Remote Access' },
  'settings:sharing': { phone: 'More › Settings › Devices & Access › Share Links' },
  'settings:passit': { phone: 'More › Settings › Devices & Access › Pass It' },
  'settings:notifications': { phone: 'More › Settings › Notifications' },
  // Account & Backup: Back Up & Move until Bold Bridge accounts exist, its Account tab theirs
  // (server/account.js: account-ui follows it on a phone, and each way into the section and its tabs).
  'settings:account-backup': { phone: 'More › Settings › Back Up & Move' },
  'settings:account': { phone: 'More › Settings › Account & Backup › Account', accounts: true },
  'settings:backup': { phone: 'More › Settings › Back Up & Move › Back Up & Move' },
  'settings:deleted': { phone: 'More › Settings › Back Up & Move › Recently Deleted', shows: '.modal.settings .st-tabs [role="tab"]:has-text("Recently Deleted")' },
  'settings:about': { phone: 'More › Settings › About & Updates' },
  // The sidebar's rows and tools, by their names (Rail.jsx).
  'rail:Home': { phone: 'Home', shows: '.hm', trial: 'home' },
  'rail:New Agent': { phone: 'Agents › New Agent', shows: '.home-title' },
  'rail:Chief of Staff': { phone: 'Chief', shows: '.mate-hero, .console' },
  'rail:Meetings': { phone: 'Meetings', shows: '.m-meetings' },
  'rail:Record a meeting now': { phone: 'Meetings', shows: '.m-meetings button:has-text("Start recording")' },
  'rail:Studio': { phone: 'More › Studio', shows: '.sd-home' },
  'rail:Tools': { phone: 'More › Tools', shows: '.tl-page .tl-tile' },
  'rail:Computer Use': { phone: 'More › Computer Use', shows: '.sp-panel' },
  'rail:Insights': { phone: 'More › Insights', shows: '.ip.phone .ip-body' },
  'rail:Open Models': { phone: 'More › Open Models', shows: '.om.phone .om-body' },
  // More's Devices: Settings at Devices & Access, at Computers.
  'rail:Devices': { phone: 'More › Devices', shows: '.modal.settings .st-tabs [role="tab"][data-tab="machines"][aria-selected="true"]' },
  'rail:New Space': { phone: 'Agents › New Space' },
  'rail:New terminal': { phone: 'Search › New terminal' },
  'rail:History': { phone: 'Search › Search history and closed agents', shows: '.m-body > .modal.history.in-tab' },
  // The sidebar's Bots (a beta feature), and its +: More's Bots on a phone, its three tabs and New bot.
  'rail:Bots': { phone: 'More › Bots', shows: '[data-setting="phone-bots"]' },
  'rail:New bot': { phone: 'More › Bots › New bot', shows: '.bp-new [data-setting="bots-chat"]' },
  'rail:More': { none: 'It opens Studio, Tools, Computer Use, Insights and Open Models in the sidebar; a phone has them in its own More' },
  'rail:Collapse all spaces': { none: 'Spaces fold in the sidebar; a phone lists the agents in Agents' },
  'rail:Expand all spaces': { none: 'Spaces fold in the sidebar; a phone lists the agents in Agents' },
}

// ---------- every desktop place is listed ----------
// Read with \n line ends, as a Windows checkout may have them \r\n.
const source = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n')
const app = source('src', 'App.jsx')
const views = Object.keys(Function(`return ${/const VIEWS = (\{[^\n]*\})\n/.exec(app)?.[1].replace(/tx\(('[^']*')\)/g, '$1') || '{}'}`)())
const actions = [...app.matchAll(/\{ id: '(a:[\w-]+)'/g)].map((m) => m[1])
const settings = source('src', 'components', 'Settings.jsx')
const sections = [...(/export const SECTIONS = \[([\s\S]*?)\n\]/.exec(settings)?.[1] || '').matchAll(/\{ id: '([\w-]+)'/g)].map((m) => `settings:${m[1]}`)
// Each section's name and what's in it, as the phone's list of them shows them. (One marked mac,
// Mail & Calendar, is there only where Apple Mail can be read; one with tabs marked accounts goes by
// its other name, NO_ACCOUNTS, until Bold Bridge accounts exist, which none here do.)
const unq = (x) => x.replace(/\\'/g, "'")
const noAccounts = Object.fromEntries([...(/const NO_ACCOUNTS = \{([^\n]*)\n/.exec(settings)?.[1] || '').matchAll(/'([\w-]+)': \{ label: tx\('((?:[^'\\]|\\.)+)'\), hint: tx\('((?:[^'\\]|\\.)+)'\)/g)].map((m) => [m[1], { name: unq(m[2]), hint: unq(m[3]) }]))
const named = [...(/export const SECTIONS = \[([\s\S]*?)\n\]/.exec(settings)?.[1] || '').matchAll(/\{ id: '([\w-]+)', label: tx\('((?:[^'\\]|\\.)+)'\), icon: '[\w-]+', hint: tx\('((?:[^'\\]|\\.)+)'\)(, mac: true)?(, beta: true)?/g)]
  .filter((m) => !m[4] || IS_MAC).map((m) => ({ name: unq(m[2]), hint: unq(m[3]), beta: !!m[5], ...noAccounts[m[1]] }))
ok(views.length >= 5 && views.includes('view:studio') && !views.includes('view:dictations') && !views.includes('view:whiteboards') && !views.includes('view:files'), 'the desktop\'s views are read from App.jsx (Dictations a tab of Meetings, whiteboards and Folders in Studio: no views of their own)', views)
ok(actions.length >= 30 && actions.includes('a:boards') && !actions.includes('a:files'), 'and ⌘K\'s actions (Studio\'s one entry for your files, no Folders)', actions.length)
ok(sections.length >= 8 && named.length >= 9 && named.some((x) => x.name === 'Bots' && !x.beta), 'and Settings\' sections (Bots among them, not a beta feature any more)', { sections, named })
const missing = (ids) => ids.filter((id) => !PATHS[id])
for (const [what, ids] of [['view', views], ['⌘K action', actions], ['Settings section', sections]]) {
  ok(!missing(ids).length, `every desktop ${what} has a way in on a phone, or says why not (add it to PATHS here)`, missing(ids))
}

// Meeting Insights on (as it is by itself after 5 meetings) and Scheduled Routines on, as it starts:
// their ways in are checked too. Home turned off until its own part below.
const kit = await startKit('phone-parity', { config: { meetings: { insights: true }, home: { on: false } } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  await kit.api('/setup', { name: 'Tester' })
  // A dictation and a board, so Meetings' Dictations tab shows, and a board opens.
  await kit.api('/dictations', { text: 'A note to self', ms: 1200 }).catch(() => {})
  const board = (await kit.api('/boards', { title: 'Parity board' })).id

  // ---------- the desktop's sidebar and ⌘K, as they are ----------
  const desk = await page(b, kit.url)
  await desk.p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
  await until(() => desk.p.locator('.rail-nav-btn', { hasText: 'Studio' }).count(), 8000)
  const rail = await desk.p.evaluate(() => [
    ...[...document.querySelectorAll('.rail-new, .rail-new-space, .rail-nav .rail-nav-btn')].map((e) => e.innerText.split('\n')[0].trim()),
    ...[...document.querySelectorAll('.rail-tools .rail-tool, .rail-nav .rail-rec')].map((e) => e.getAttribute('aria-label')),
  ].filter(Boolean))
  ok(rail.includes('Studio') && rail.includes('History'), 'the desktop\'s sidebar rows and tools are read', rail)
  ok(!rail.some((r) => ['Whiteboards', 'Dictations', 'Files', 'Folders'].includes(r)), 'the sidebar has Studio, and no Whiteboards, Dictations, Files or Folders row', rail)
  ok(!missing(rail.map((r) => `rail:${r}`)).length, 'every row and tool in the desktop\'s sidebar has a way in on a phone, or says why not', missing(rail.map((r) => `rail:${r}`)))
  await desk.p.keyboard.press('ControlOrMeta+k')
  await desk.p.waitForSelector('.pal-item', { timeout: 5000 })
  const shown = await desk.p.evaluate(() => [...document.querySelectorAll('.pal-item[data-id^="a:"]')].map((e) => e.dataset.id))
  ok(shown.length >= 20 && !missing(shown).length, 'and every action ⌘K offers on the desktop', missing(shown))
  await desk.p.keyboard.press('Escape')
  // Settings on the desktop, to see it's as it is there: You, with the sections down the left.
  await desk.p.locator('.settings-btn').click()
  await desk.p.locator('.modal.settings .st-nav').waitFor({ timeout: 8000 })
  const deskSettings = await desk.p.evaluate(() => ({ title: document.querySelector('.st-head h3')?.innerText.trim(), nav: [...document.querySelectorAll('.st-nav .st-nav-item')].map((e) => e.querySelector(':scope > span:not(.st-chip):not(.gi)')?.innerText.trim()), bar: !!document.querySelector('.st-bar, .st-back, .st-list') }))
  await desk.p.keyboard.press('Escape')
  ok(!desk.errors.length, 'no page errors on the desktop', desk.errors)
  await desk.ctx.close()

  // ---------- each path, followed on a phone ----------
  const TABS = ['Today', 'Chief', 'Agents', 'Meetings', 'More']
  const MORE = ['Tools', 'Computer Use', 'Studio', 'Devices', 'Bots', 'Insights', 'Open Models', 'Usage', 'Settings']
  MORE.splice(MORE.indexOf('Usage'), 0, 'Memory', 'To Keep')
  // (Opened over the page, not a place: tapped once, as a second tap would land on its box.)
  const OVER = new Set(['Computer Use'])
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // A tab by its name, whole, and each tab's name in the row; a place in More's sheet by its name.
  const tab = (p, name) => p.locator('.tabbar [role="tab"]', { has: p.locator('.tab-label', { hasText: new RegExp(`^${esc(name)}$`) }) })
  const tabNames = async (p) => (await p.locator('.tabbar [role="tab"] .tab-label').allInnerTexts()).map((x) => x.trim())
  const tabOn = async (p) => (await p.locator('.tabbar [role="tab"][aria-selected="true"] .tab-label').innerText().catch(() => '')).trim()
  const placeOn = (p) => p.locator('#m-panel').getAttribute('data-place').catch(() => null)
  const inMore = (p, name) => p.locator('.more-sheet .more-item', { has: p.locator('.more-label', { hasText: new RegExp(`^${esc(name)}$`) }) })
  const moreNames = async (p) => {
    await tab(p, 'More').click()
    await p.locator('.more-sheet .more-item').first().waitFor({ timeout: 5000 }).catch(() => {})
    const names = (await p.locator('.more-sheet .more-label').allInnerTexts()).map((x) => x.trim())
    await p.keyboard.press('Escape')
    await until(async () => !(await p.locator('.more-back').count()), 3000, 50)
    return names
  }
  // A place from More: More, then the place in its sheet.
  const fromMore = async (p, name) => {
    await tab(p, 'More').click()
    if (!(await inMore(p, name).first().waitFor({ timeout: 4000 }).then(() => true, () => false))) return false
    await inMore(p, name).first().click()
    return true
  }
  // Settings showing a section on a phone: its name over it, with ‹ Settings beside.
  const at = (p, name, ms) => until(async () => (await p.locator('.st-bar h3').innerText().catch(() => '')).trim() === name && p.locator('.st-bar .st-back').isVisible(), ms)
  const follow = async (p, route, tabs = TABS, shows = null) => {
    let [first, ...rest] = route.split(' › ')
    if (first === 'Search') {
      await p.locator('.search-btn').click()
      await p.locator('.palette input').fill(rest.join(' › '))
      const item = p.locator('.pal-item', { hasText: rest.join(' › ') }).first()
      if (!(await item.waitFor({ timeout: 4000 }).then(() => true, () => false))) return `Search doesn't offer "${rest.join(' › ')}"`
      // (A place opened there, from ⌘K's actions rather than the manual's answers; an action, offered
      // only: starting a terminal isn't for here.)
      if (shows) await p.locator('.pal-item[data-id^="a:"]', { hasText: rest.join(' › ') }).first().click()
      return null
    }
    if (!tabs.includes(first)) return `"${first}" isn't a tab`
    // Tapped twice, as a place tapped while it's open goes back to its top: Studio keeps the file it
    // last showed across a reload, which isn't where a path starts.
    if (first === 'More') {
      first = rest.shift()
      for (let i = 0; i < (OVER.has(first) ? 1 : 2); i++) if (!(await fromMore(p, first))) return `More has no "${first}"`
    } else {
      await tab(p, first).click()
      await tab(p, first).click()
    }
    if (first === 'Settings' && rest.length) {
      const row = p.locator('.m-body .modal.settings .st-list-row', { has: p.locator('b', { hasText: new RegExp(`^${esc(rest[0])}(\\s*beta)?$`, 'i') }) })
      if (!(await row.first().waitFor({ timeout: 4000 }).then(() => true, () => false))) return `Settings lists no "${rest[0]}"`
      await row.first().click()
      return (await at(p, rest[0], 4000)) ? null : `Settings doesn't open at "${rest[0]}" with ‹ Settings`
    }
    for (const name of rest) {
      // ⋯: the screen's own More, what isn't its main action is under it (a menu's items then).
      const btn = name === '⋯' ? p.locator('.m-body button[aria-haspopup="menu"][aria-label="More"]:visible') : p.locator(`.m-body button:visible, .m-body a:visible`, { hasText: name })
      if (!(await btn.first().waitFor({ timeout: 4000 }).then(() => true, () => false))) return `no "${name}" to tap`
      await btn.first().click()
    }
    return null
  }
  for (const width of [375, 430]) {
    const ph = await page(b, kit.url, { phone: true })
    await ph.p.setViewportSize({ width, height: 860 })
    await ph.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    const tabs = await tabNames(ph.p)
    ok(tabs.join('|') === TABS.join('|'), `${width}: five tabs, Today (Home turned off), Chief, Agents, Meetings and More`, tabs)
    const more = await moreNames(ph.p)
    ok(more.join('|') === MORE.join('|'), `${width}: More has Tools, Computer Use, Studio, Devices, Bots, Insights, Open Models, Usage and Settings`, more)
    const routes = [...new Map(Object.values(PATHS).filter((x) => x.phone && !x.trial && !x.accounts && (!x.mac || IS_MAC)).map((x) => [`${x.phone}|${x.shows || ''}`, x])).values()]
    const bad = []
    for (const r of routes) {
      await ph.p.goto(kit.url)
      await ph.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
      const why = await follow(ph.p, r.phone, TABS, r.shows).catch((e) => e.message)
      if (why) { bad.push(`${r.phone}: ${why}`); continue }
      if (r.shows && !(await ph.p.locator(r.shows).first().waitFor({ timeout: 8000 }).then(() => true, () => false))) bad.push(`${r.phone}: ${r.shows} doesn't show`)
    }
    ok(!bad.length, `${width}: every path is there on the phone and opens its place (${routes.length} of them)`, bad)

    // ⌘K's usage on a phone, from another tab: what's left in Usage, its history in Insights.
    const notThere = []
    for (const [label, place, shows] of [['Show usage', 'usage', '.m-place > .ustats'], ['Usage stats and history', 'insights', '.m-place .ip .ustats']]) {
      await ph.p.goto(kit.url)
      await ph.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
      await tab(ph.p, 'Chief').click()
      await ph.p.locator('.search-btn').click()
      await ph.p.locator('.palette input').fill(label)
      await ph.p.locator('.pal-item', { hasText: label }).first().click({ timeout: 4000 }).catch(() => {})
      const there = await until(async () => (await tabOn(ph.p)) === 'More' && (await placeOn(ph.p)) === place && ph.p.locator(shows).isVisible(), 8000)
      if (!there) notThere.push(label)
    }
    ok(!notThere.length, `${width}: ⌘K's Show usage opens Usage and Usage stats and history Insights at Usage, More lit`, notThere)

    // ---------- Settings, as a phone's settings ----------
    await ph.p.goto(kit.url)
    await ph.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    await fromMore(ph.p, 'Settings')
    await fromMore(ph.p, 'Settings')
    await ph.p.locator('.modal.settings .st-list-row').first().waitFor({ timeout: 8000 }).catch(() => {})
    const sheet = () => ph.p.evaluate(() => {
      const m = document.querySelector('.modal.settings')
      const r = m?.getBoundingClientRect()
      return {
        title: document.querySelector('.st-bar h3')?.innerText.trim() || null,
        back: document.querySelector('.st-bar .st-back')?.innerText.trim() || null,
        closes: m ? m.querySelectorAll('[aria-label="Close settings"]').length : 0,
        tabs: !!m?.querySelector('.st-nav-item'),
        full: !!r && Math.round(r.left) === 0 && Math.round(r.width) === innerWidth,
        lede: m?.querySelector('.st-lede')?.innerText.trim() || null,
        rows: [...(m?.querySelectorAll('.st-list-row') || [])].map((e) => { const b = e.getBoundingClientRect(); const n = e.querySelector('b'); return { name: [...(n?.childNodes || [])].filter((c) => !c.classList?.contains('st-chip')).map((c) => c.textContent).join('').trim(), beta: !!n?.querySelector('.st-chip.beta'), hint: e.querySelector('.m-more-text > span')?.innerText.trim(), icon: !!e.querySelector('.gi svg'), h: Math.round(b.height), inside: b.left >= 0 && b.right <= innerWidth } }),
      }
    })
    const list = await sheet()
    const listed = list.rows.length === named.length && named.every((s, i) => list.rows[i].name === s.name && list.rows[i].hint === s.hint && list.rows[i].beta === s.beta)
    const desktopAsThere = deskSettings.title === 'You' && deskSettings.nav.join('|') === named.map((s) => s.name).join('|') && !deskSettings.bar
    ok(listed && list.rows.every((x) => x.icon && x.h >= 44 && x.inside) && list.title === 'Settings' && !list.back && list.closes === 0 && !list.tabs && list.full && desktopAsThere,
      `${width}: Settings, from More, opens at the list of its sections in Title Case (the same ones as on a desktop, a beta feature's marked Beta), a whole row each (44 px or more) with its icon and what's in it, under Settings with no close (a place, as the others are), rather than a strip of tabs (on a desktop: You, with the sections down the left)`, { list, named, deskSettings })
    let f = await phoneFaults(ph.p, '.modal.settings')
    ok(!Object.keys(f).length, `${width}: the list fits the phone (nothing wider, past its edge, sideways or cut off; each target 40 px and uncovered)`, f)
    await shot(ph.p, `${tag}phone-settings-${width}`)
    // (Each tap gives up after a moment, so a missing control fails its own check below.)
    const tap = (l) => l.click({ timeout: 4000 }).catch(() => {})
    await tap(ph.p.locator('.modal.settings .st-list').getByText('You', { exact: true }))
    await at(ph.p, 'You', 4000)
    const voice = await sheet()
    ok(voice.title === 'You' && voice.back === 'Settings' && voice.closes === 0 && !voice.rows.length && !voice.tabs && voice.full && voice.lede === named.find((s) => s.name === 'You')?.hint,
      `${width}: a section opens full width, its name over it with ‹ Settings beside, and what's in it at the top`, voice)
    f = await phoneFaults(ph.p, '.modal.settings .st-bar')
    ok(!Object.keys(f).length, `${width}: its bar fits the phone (‹ Settings and the name, each whole, nothing cut off)`, f)
    await shot(ph.p, `${tag}phone-settings-voice-${width}`)
    await tap(ph.p.locator('.st-bar .st-back'))
    const backed = await sheet()
    // Another tab, and Settings again: where it was left.
    await tap(tab(ph.p, 'Chief'))
    const left = !!(await until(async () => !(await ph.p.locator('.modal.settings').count()), 4000))
    await fromMore(ph.p, 'Settings').catch(() => {})
    await ph.p.locator('.modal.settings .st-list-row').first().waitFor({ timeout: 4000 }).catch(() => {})
    const again = await sheet()
    ok(backed.title === 'Settings' && backed.rows.length === named.length && !backed.back && left && again.title === 'Settings' && again.rows.length === named.length, `${width}: ‹ Settings goes back to the list; another tab leaves Settings, and More's Settings shows it again where it was`, { backed, left, again })

    // Opened at a section: there, with ‹ Settings back to the list. A link to it (from Meetings, the
    // tour, a fix), ⌘K, a link from inside Settings, and a link to the section it opened at.
    const deep = [['ask-before-signing', 'Studio'], ['voice', 'Meetings & Voice'], ['dictation', 'Meetings & Voice'], ['accounts', 'Agents & Models'], ['machines', 'Devices & Access'], ['remote-devices', 'Devices & Access'], ['notify', 'Notifications'], ['permissions', 'You'], ['general', 'You'], ['about', 'About & Updates']]
    const missed = []
    const open = (section) => ph.p.evaluate((section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } })), section)
    for (const [section, name] of deep) {
      await open(section)
      if (!(await at(ph.p, name, 4000))) { missed.push(`${section}: ${JSON.stringify(await sheet())}`); continue }
      // Back to the list, then a link to the same section again: there again.
      await tap(ph.p.locator('.st-bar .st-back'))
      await open(section)
      if (!(await at(ph.p, name, 4000))) missed.push(`${section}, again from the list: ${JSON.stringify(await sheet())}`)
      // A link from inside Settings, to another section.
      await open('bots')
      if (!(await at(ph.p, 'Bots', 4000))) missed.push(`${section}, then a link to Bots: ${JSON.stringify(await sheet())}`)
      // (And away to another tab, so the next link comes from outside Settings.)
      await tap(tab(ph.p, 'Chief'))
      await until(async () => !(await ph.p.locator('.modal.settings').count()), 4000)
    }
    await tap(ph.p.locator('.search-btn'))
    await ph.p.locator('.palette input').fill('Model Providers', { timeout: 4000 }).catch(() => {})
    await tap(ph.p.locator('.pal-item[data-id="a:providers"]'))
    if (!(await at(ph.p, 'Agents & Models', 4000)) || (await ph.p.locator('.modal.settings .st-tabs [role="tab"][aria-selected="true"]').innerText().catch(() => '')) !== 'Model Providers') missed.push(`⌘K's Model Providers: ${JSON.stringify(await sheet())}`)
    ok(!missed.length, `${width}: Settings opened at a section lands on it with ‹ Settings (a link to it, again from the list, a link from inside Settings, ⌘K)`, missed)
    await shot(ph.p, `${tag}phone-settings-providers-${width}`)

    // The tabs: each a whole thumb-sized target, nothing wider than the phone.
    await ph.p.goto(kit.url)
    await ph.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    const each = await ph.p.evaluate(() => [...document.querySelectorAll('.tabbar [role="tab"]')].map((e) => { const r = e.getBoundingClientRect(); return { name: e.querySelector('.tab-label').innerText, h: Math.round(r.height), w: Math.round(r.width) } }))
    ok(each.length === TABS.length && each.every((r) => r.h >= 44 && r.w >= 44), `${width}: each of the five tabs at least 44 px each way`, each)
    ok(await ph.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${width}: nothing wider than the phone`)
    await shot(ph.p, `${tag}phone-tabs-${width}`)

    // Whiteboards, in Studio: the list, a board from it, its way back, and AI Assist's Draw this.
    const all = [...each.map((r) => r.name), ...(await moreNames(ph.p))]
    ok(all.filter((r) => r === 'Studio').length === 1 && !all.some((r) => ['Whiteboards', 'Dictations', 'Files', 'Folders'].includes(r)), `${width}: Studio in More, one place for your files, and no Whiteboards, Dictations, Files or Folders among the tabs or in More`, all)
    await fromMore(ph.p, 'Studio')
    await ph.p.waitForSelector('.sd-home', { timeout: 15000 })
    ok(await ph.p.locator('.m-place .sd-home').isVisible() && !(await ph.p.locator('.m-place > .m-view-back').count()), `${width}: Studio opens from More, nothing over it`)
    // Its lists and folders are its own sidebar, a screen of its own on a phone (its back arrow).
    await ph.p.locator('.fx-bar button[aria-label="All locations"]').click()
    ok(await ph.p.locator('.fx.narrow .fx-side-row[data-label="Home"]').waitFor({ timeout: 8000 }).then(() => true, () => false), `${width}: its sidebar has Studio's lists and your folders`)
    await ph.p.locator('.fx-side-row[data-shelf="kind:board"]').click()
    await ph.p.waitForSelector('.sd-home .wb-home', { timeout: 15000 })
    ok(!!(await until(() => ph.p.locator('.sd-home .wb-card', { hasText: board }).count(), 8000)) && await ph.p.locator('.sd-home .wb-ask textarea').isVisible(), `${width}: Studio's Whiteboards lists your boards, with what to draw above them`)
    await ph.p.locator('.wb-card', { hasText: board }).locator('.wb-thumb').click()
    ok(!!(await until(() => ph.p.locator('.excalidraw canvas').count(), 30000)), `${width}: a board opens from the list, in Studio`)
    ok((await tabOn(ph.p)) === 'More' && (await placeOn(ph.p)) === 'studio' && !(await ph.p.locator('.m-place > .m-view-back').count()), `${width}: still Studio, More lit, with the board's own way back only`)
    await ph.p.locator('.wb-view .pane-extras button[aria-label="AI Assist"]').click()
    await ph.p.locator('.ai-menu button', { hasText: 'Draw this' }).click()
    ok(!!(await until(() => ph.p.locator('.wb-draw textarea').isVisible(), 8000)), `${width}: AI Assist's Draw this opens on the board`)
    await shot(ph.p, `${tag}phone-board-${width}`)
    await ph.p.locator('.wb-view button[aria-label="Back to Studio"]').click()
    ok(!!(await until(() => ph.p.locator('.sd-home .wb-home').isVisible(), 8000)), `${width}: and its Back goes to the list, in Studio`)
    await ph.p.locator('.wb-card', { hasText: board }).locator('.wb-thumb').click()
    await until(() => ph.p.locator('.excalidraw canvas').count(), 30000)
    await fromMore(ph.p, 'Studio')
    ok(!!(await until(async () => await ph.p.locator('.sd-home').isVisible() && !(await ph.p.locator('.excalidraw canvas').count()), 8000)), `${width}: More's Studio tapped again goes back to its home`)
    // (Going from one path to the next loads the page again, cutting off its requests and any part of
    // the app still loading, which WebKit reports as errors. A part that can't load at all fails the
    // path's own check above.)
    ok(!ph.errors.filter((e) => !/\/api\/\S+ due to access control checks|^TypeError: Importing a module script failed\.$/.test(e)).length, `${width}: no page errors`, ph.errors)
    await ph.ctx.close()
  }

  // ---------- Home on, as it is unless turned off ----------
  // Home is the first tab and where the phone opens: each of Home's paths, and Today's (from Search,
  // with Home on) and Usage's (More's).
  await kit.api('/settings', { home: { on: true } }, 'PATCH')
  {
    const HOME_TABS = ['Home', ...TABS.slice(1)]
    const ph = await page(b, kit.url, { phone: true })
    await ph.p.setViewportSize({ width: 375, height: 860 })
    await ph.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    // (The tabs are the usual ones until the page has its settings, a moment after it opens.)
    await until(async () => (await tabNames(ph.p)).join('|') === HOME_TABS.join('|'), 10000)
    const tabs = await tabNames(ph.p)
    ok(tabs.join('|') === HOME_TABS.join('|'), 'Home on: Home is the first tab, then Chief, Agents, Meetings and More', tabs)
    ok(!!(await until(() => ph.p.locator('.hm').isVisible(), 10000)), 'and the phone opens at Home')
    const today = [['Search › Markets & news', '.m-today'], ...(IS_MAC ? [['Search › Open calendar', '.m-today'], ['Search › Open mail', '.m-today']] : []),
      ['More › Usage', '.m-place > .ustats']].map(([phone, shows]) => ({ phone, shows }))
    const routes = [...new Map([...Object.values(PATHS).filter((x) => x.trial === 'home'), ...today].map((x) => [`${x.phone}|${x.shows || ''}`, x])).values()]
    const bad = []
    for (const r of routes) {
      await ph.p.goto(kit.url)
      await ph.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
      // Opened again, it has the usual tabs until its settings come.
      await until(async () => (await tabNames(ph.p)).join('|') === HOME_TABS.join('|'), 10000)
      const why = await follow(ph.p, r.phone, HOME_TABS, r.shows).catch((e) => e.message)
      if (why) { bad.push(`${r.phone}: ${why}`); continue }
      if (r.shows && !(await ph.p.locator(r.shows).first().waitFor({ timeout: 8000 }).then(() => true, () => false))) bad.push(`${r.phone}: ${r.shows} doesn't show`)
    }
    ok(!bad.length, `Home on: each of its paths, and Today and Usage, is there on the phone and opens its place (${routes.length} of them)`, bad)
    // Left at Meetings, Bridge AI restarted, and the phone app opened again: where it was left, not
    // Home (Home is where it starts only on its very first open, as above).
    await follow(ph.p, 'Meetings', HOME_TABS)
    await kit.restart()
    await ph.p.goto(kit.url)
    await ph.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    await until(async () => (await tabNames(ph.p)).join('|') === HOME_TABS.join('|'), 10000)
    await ph.p.waitForTimeout(2000)
    const back = await tabOn(ph.p)
    ok(back === 'Meetings' && !(await ph.p.locator('.hm').isVisible()), 'Home on: left at Meetings, restarted and opened again: Meetings, not Home', back)
    // Edit Home on a phone: a long press on a tile (as on an iPhone's home screen), besides Search's
    // Edit Home above, and the Edit button at Home's top. It fits the phone.
    // (Opened again, it's at the tab it last showed: Home's tapped.)
    await ph.p.goto(kit.url)
    await ph.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    await until(async () => (await tabNames(ph.p)).join('|') === HOME_TABS.join('|'), 10000)
    await follow(ph.p, 'Home', HOME_TABS)
    const name = ph.p.locator('.hm .ht-grid > [data-tile] .ht-h').first()
    await name.waitFor({ timeout: 15000 })
    const box = await name.boundingBox()
    const finger = { pointerType: 'touch', pointerId: 5, isPrimary: true, clientX: box.x + 12, clientY: box.y + box.height / 2 }
    await name.dispatchEvent('pointerdown', finger)
    await ph.p.waitForTimeout(700)
    await name.dispatchEvent('pointerup', finger).catch(() => {})
    const edit = !!(await until(() => ph.p.locator('.ht-wrap.editing').isVisible(), 4000))
    const f = edit ? await phoneFaults(ph.p, '.hm') : {}
    ok(edit && !Object.keys(f).length, 'Home on: a long press on a tile is the phone\'s Edit Home, and it fits', { edit, f })
    await shot(ph.p, `${tag}phone-edit-home`)
    await ph.p.locator('.hm-done').click({ force: true })
    // (Bridge AI restarting cuts off the app's own files the page was fetching ahead, which WebKit
    // reports as errors: withoutCutOff.)
    ok(!withoutCutOff(ph.errors).filter((e) => !/^TypeError: Importing a module script failed\.$/.test(e)).length, 'Home on: no page errors', ph.errors)
    await ph.ctx.close()
  }
  await kit.api('/settings', { home: { on: false } }, 'PATCH')

  // ---------- Share Links on a phone ----------
  // As on a computer: on as Bridge AI starts, Settings › Devices & Access › Share Links has its switch
  // at the top, not marked Beta, then the links; turned off there from the phone, it's off, and Your
  // Features has its card, off; Studio › Shared has the switch first too.
  {
    const ph = await page(b, kit.url, { phone: true })
    await ph.p.setViewportSize({ width: 375, height: 860 })
    await ph.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
    await listening(ph.p, 'bridge-open-settings')
    await ph.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'sharing' } })))
    const sw = ph.p.locator('.modal.settings .st-sections > .st-feature[data-setting="share-links-on"]:first-child')
    const there = await sw.waitFor({ timeout: 8000 }).then(() => true, () => false)
    ok(there && await sw.locator('.st-chip.beta').count() === 0 && await sw.locator('input[role="switch"]').isChecked() && await ph.p.locator('.modal.settings [data-setting="shares"]').isVisible(), 'Share Links on a phone: Settings › Devices & Access › Share Links has its switch at the top, not marked Beta and on, then the links')
    const f = await phoneFaults(ph.p, '.modal.settings')
    ok(!Object.keys(f).length, 'Share Links on a phone: it fits (nothing wider, cut off or too small to tap)', f)
    await shot(ph.p, `${tag}phone-share-links`)
    await sw.locator('input[role="switch"]').click()
    ok(!!(await until(async () => (await kit.api('/config')).features?.['share-links'] === false, 5000)), 'Share Links on a phone: turned off there, it\'s off')
    await fromMore(ph.p, 'Studio')
    await ph.p.waitForSelector('.sd-home', { timeout: 15000 })
    await ph.p.locator('.fx-bar button[aria-label="All locations"]').click()
    await ph.p.locator('.fx-side-row[data-shelf="shared"]').click()
    ok(await ph.p.locator('.sd-shared > .st-feature[data-setting="share-links-on"]:first-child input[role="switch"]').waitFor({ timeout: 8000 }).then(() => true, () => false), 'Share Links on a phone: Studio › Shared has its switch first')
    ok(!ph.errors.filter((e) => !/\/api\/\S+ due to access control checks|^TypeError: Importing a module script failed\.$/.test(e)).length, 'Share Links on a phone: no page errors', ph.errors)
    await ph.ctx.close()
    await kit.api('/settings', { shareLinks: { on: true } }, 'PATCH')
  }

  // A phone that had the Terminals tab open (before More, of 3.8.3 and before): Terminals, Agents lit.
  const old = await page(b, kit.url, { phone: true, store: { 'cc-mtab': 'herdr' } })
  await old.p.waitForSelector('.tabbar [role="tab"]', { timeout: 20000 })
  ok(!!(await until(async () => (await tabOn(old.p)) === 'Agents' && (await placeOn(old.p)) === 'terminals' && old.p.locator('.m-place .terms').count(), 8000)), 'a phone that had the Terminals tab open opens on Terminals, Agents lit')
  ok(!old.errors.length, 'no page errors there', old.errors)
  await old.ctx.close()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
