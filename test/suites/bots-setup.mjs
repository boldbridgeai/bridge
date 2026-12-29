// Bots in the sidebar and set up in one conversation (Bots: on unless turned off; a beta feature,
// slack-bot, before), with a stand-in model for AI Assist (stand-ins/model.mjs), the stand-in Slack, a
// stand-in MCP server (stand-ins/mcp-server.mjs, in Claude Code's own list) and Claude Code answering
// (stand-ins/bot-claude.cjs in front of helper-claude.cjs).
//   No model: + New bot opens the chat, which says there's none yet and offers the form; the words
//   still make a draft, from what they say plainly (a name, the folder named, the picks), the chat
//   saying so. With AI Assist's model: Bots in the sidebar (Make your first bot); + New bot opens the
//   chat asking what it's for, where it answers and who may ask (two picks, which hold over the
//   words); the owner's words make a draft, its tab named so, whose page is the chat and one card of
//   lines in plain words (its name, instructions, folders among those Bridge AI knows, its model and
//   fallbacks, who may ask, what it may do, where it answers; the people and channels named, its MCP
//   server and limits under More Options), each changed in place or in words; nothing is set up until
//   Create, and a Create that Settings' checks turn down (a folder that isn't there) makes nothing.
//   Edits files only when it's asked for, in the folders it reads, and only with Claude Code to make
//   them (else made reading only, saying why). Create: the bot as proposed, reached through the
//   shared Slack connection made for it then, connected as its chat walks through it (both tokens
//   pasted at once in its one secure field, which never shows them back; each step said as it's
//   done), you there in one click, live in #launch with a test message it says there (its own
//   words, only in a channel it's in); the people named found once it's connected and added only
//   once confirmed; a change in words shown first and applied on confirm, or left; one Settings
//   refuses (the whole home folder) changes nothing. A second bot reuses the connection: nothing to
//   set up, live at once. The Chief of
//   Staff's `bridge bot draft`: a draft among Bots' drafts, nothing of it live until Create. Its MCP
//   servers: their tools listed with which only read; a run gets only its servers (--mcp-config,
//   --strict-mcp-config, never a folder it may read), every tool for you and the people named, only
//   the read-only ones for anyone else, and Activity records the tools it used. A test session (asked
//   once, as this server keeps no sessions) as it goes: what it's reading and the time so far, Stop,
//   and the answer the moment it's there. Someone else's
//   Claude Code settings in a bot's folder (reads anywhere, a command run as it starts): its run
//   loads only your own and Bridge AI's, so neither holds; an agent of your own there loads them as
//   before; a Claude Code too old for that starts no run, saying why. Settings › Bots opens Bots.
//   What lets a bot do more (each setting that widens it): only from the app's own window or a kept
//   phone, never a program or a browser tab, which can only take away; a change that does both widens.
//   What it's told (its instructions, what it's for, what it remembers): the same, a program's memory
//   proposed. A draft a program changed since you looked isn't made. With no app on the server, its
//   own page may do these, and a program still can't.
//   AI Assist's chat takes Enter as every message box does (src/enter.js): the caret back in the
//   words a new line, the hint saying ⌘⏎ sends, which it does.
//   The pages in light and dark, on a computer and a phone (its Bots tab).
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, startSlack, startModel, startLocalModel, checks, until, sleep, browser, page, shot, phoneFaults, ROOT, TEST, tapPlace, asPerson } from '../lib/harness.mjs'
import { lookers, openSettings, openBot as openBotSettings } from '../lib/bots.mjs'

// Bots (the sidebar's, a phone's Bots tab) at its Bots tab; a bot's page from its card (a draft's
// from its chip); AI Assist's chat for a new bot, from + beside Bots in the sidebar.
const openBots = async (p) => {
  await p.locator('.topbar, .tabbar').first().waitFor({ timeout: 20000 })
  if (await p.locator('.tabbar').count()) {
    // (Twice: a tab tapped while it shows goes to its top, wherever it was left.)
    await tapPlace(p, 'bots', { again: true })
  } else await p.locator('[data-setting="rail-bots"] .rail-nav-btn').click({ timeout: 20000 })
  await p.locator('.bh-tabs [data-tab="bots"]').click()
}
const openBot = async (p, name) => {
  await openBots(p)
  await p.locator('.bh :is(.bo-card, [data-group="drafts"] .sb-chip)', { hasText: name }).first().click()
}
const newChat = async (p) => {
  await p.locator('[data-setting="rail-bots"] .rail-bots-new').click({ timeout: 20000 })
  await p.locator('.bp-new [data-setting="bots-chat"]').waitFor({ timeout: 15000 })
}
// A line of the proposal's card, opened to change it (one at a time), and More Options.
const line = async (p, k) => {
  const l = p.locator(`.bc-proposal .bc-line[data-part="${k}"]`)
  if (!(await l.evaluate((e) => e.classList.contains('open')))) await l.locator('.bc-change').click()
  return l
}
const moreOptions = async (p) => { const d = p.locator('.bc-proposal [data-setting="bots-proposal-more"]'); if (!(await d.evaluate((e) => e.open))) await d.locator(':scope > summary').click(); return d }

const { ok, done } = checks('bots-setup')
const slack = await startSlack('bots-setup')
const model = await startModel('bots-setup')
const MCP = path.join(TEST, 'stand-ins', 'mcp-server.mjs')
// (A model on this computer, Ollama's, stood in, with none until a test gives it one; no other
// server here is reached.)
const ollama = await startLocalModel('bots-setup', 'ollama', [])
let home = null
const kit = await startKit('bots-setup', { window: true,
  config: { name: 'Tester', trials: { 'slack-bot': true } },
  env: (x) => {
    home = x.home
    for (const f of ['code/pricing', 'docs']) fs.mkdirSync(path.join(x.home, f), { recursive: true })
    fs.writeFileSync(path.join(x.home, 'code/pricing/README.md'), '# Pricing\n\nThe Team plan is $12 a seat.\n')
    fs.writeFileSync(path.join(x.home, 'docs/handbook.md'), '# Handbook\n')
    // Claude Code's own list of MCP servers, with the tracker in it (and its token).
    fs.writeFileSync(path.join(x.home, '.claude.json'), JSON.stringify({ mcpServers: { tracker: { type: 'stdio', command: process.execPath, args: [MCP], env: { TRACKER_TOKEN: 'tok-tracker-123', MCP_LOG: path.join(x.home, 'mcp-server.log') } } } }))
    return { BRIDGE_SLACK_URL: slack.url, BRIDGE_SLACK_PING_MS: '1000', BRIDGE_HELPER_GONE_MS: '3000', BRIDGE_HELPER_STALL_MS: '8000', BRIDGE_BOT_CARRY_MS: '0', BRIDGE_TEST_APP: '1', OLLAMA_HOST: ollama.url, LM_STUDIO_BASE_URL: 'http://127.0.0.1:9/v1' }
  },
})
const { botOf, events, connected } = lookers(kit, slack)
const logOf = (f) => { try { return fs.readFileSync(path.join(home, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const chief = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'chief', 'bin', 'bridge'), ...args], { encoding: 'utf8', cwd: path.join(kit.data, 'chief'), env: { ...process.env, BRIDGE_URL: kit.url, BRIDGE_HOME: kit.data, BRIDGE_THREAD: 'main' } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// (A part that crashes leaves a picture of the page as it was, for a run elsewhere to be read.)
let crashPage = null
const part = async (name, fn) => { try { await fn() } catch (e) { if (crashPage) await shot(crashPage, `${tag}bots-setup-crash-${name.replace(/[^\w-]+/g, '-')}`).catch(() => {}); ok(false, `${name}: crashed: ${e.stack}`) } }
const assist = (id) => kit.api(`/bots/${id}/assist`)
const shown = (p, sel, ms = 10000) => p.locator(sel).first().waitFor({ timeout: ms }).then(() => true, () => false)
// A folder as these checks spell it (on Windows the server says ~\code\pricing).
const fwd = (x) => String(x ?? '').replace(/\\/g, '/')
const fwds = (l) => (l || []).map(fwd)
const real = (p) => { try { return fs.realpathSync(p) } catch { return p } }

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/projects', { paths: [path.join(home, 'code/pricing')] })

  // ---------- No model ----------
  await part('no model', async () => {
    const s = await kit.api('/bots/assist')
    ok(s.assist?.model === null && s.options?.folders.some((f) => fwd(f.path) === '~/code/pricing') && s.options.mcp.includes('tracker'), 'a new chat knows there\'s no model, and what a bot can be given: the folders Bridge AI knows, your MCP servers', { assist: s.assist, options: s.options })
    const x = await page(b, kit.url, { window: kit.windowSecret, mode: 'light' })
    await newChat(x.p)
    ok(await shown(x.p, '.bc [data-kind="no-model"]') && !(await x.p.locator('.bc .bad[data-kind="no-model"]').count()), '+ New bot: a chat that says there\'s no model yet, calmly, as it can still go on', await x.p.locator('.bc').innerText().catch(() => ''))
    ok(await shown(x.p, '.bc [data-setting="bots-chat-picks"]') && await shown(x.p, '.bc .bc-form button:has-text("Set it up with the form")'), 'with its picks, and the form a click away')
    await x.p.locator('.bc .bc-form button', { hasText: 'Set it up with the form' }).click()
    ok(await shown(x.p, '.bc .bc-form .sb-new input'), 'the form, right there')
    await shot(x.p, `${tag}bots-setup-no-model`)
    ok(!x.errors.length, 'no page errors', x.errors)
    await x.ctx.close()
    // The words make a draft all the same, from what they say plainly, the picks held to.
    const r = await kit.api('/bots/assist', { text: 'Answer pricing questions from ~/code/pricing', platform: 'discord', who: 'channels' })
    const d = r.bot && await assist(r.bot.id)
    ok(!!r.bot?.draft && r.bot.name === 'Pricing Bot' && fwds(d.proposal.folders).join() === '~/code/pricing' && d.proposal.platform === 'discord' && d.proposal.who === 'channels' && d.messages.some((m) => m.kind === 'no-model-draft'), 'no model: a draft from the words (Pricing Bot, the folder named, the picks), the chat saying so', d)
    await kit.api(`/bots/${r.bot.id}`, null, 'DELETE')
    // A name said outright is the one it gets.
    const said = await kit.api('/bots/assist', { text: 'A bot called Tally that answers about the books in ~/docs' })
    ok(said.bot?.name === 'Tally', 'a name said outright ("called Tally"): that one', said.bot?.name)
    await kit.api(`/bots/${said.bot.id}`, null, 'DELETE')
    ok(!(await kit.api('/bots')).bots.length, 'discarded: no bot left')
  })

  // AI Assist's model from now on (a key, picked for Studio as AI Assist's), and Claude Code to answer.
  await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await kit.api('/settings', { studio: { model: 'openai:gpt-5' } }, 'PATCH')
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'bot-claude.cjs'), 'utf8').replace('require(HELPER_CLAUDE)', `require(${JSON.stringify(path.join(TEST, 'stand-ins', 'helper-claude.cjs'))})`))
  await kit.api('/agents/catalog')

  const { ctx, p, errors } = await page(b, kit.url, { window: kit.windowSecret, mode: 'light' })
  crashPage = p
  let id = null
  // ---------- The sidebar, + and the chat ----------
  await part('sidebar and chat', async () => {
    ok(await shown(p, '[data-setting="rail-bots"] .rail-nav-btn'), 'the sidebar has Bots')
    await p.locator('[data-setting="rail-bots"] .rail-nav-btn').click()
    ok(await until(async () => /Make Your First Bot/.test(await p.locator('.bh').innerText()), 10000), 'with no bot yet: Make Your First Bot')
    ok(await shown(p, '[data-setting="rail-bots-first"]'), 'and the sidebar offers it too, under Bots')
    await newChat(p)
    ok(await shown(p, '.bc .bc-examples') && /What's this bot for\?/.test(await p.locator('.bc .bc-assist').first().innerText()), '+ New bot: the chat, asking what it\'s for, with examples')
    const picks = await p.locator('.bc [data-setting="bots-chat-picks"] [role="radio"]').evaluateAll((l) => l.map((e) => `${e.dataset.platform || e.dataset.who}:${e.getAttribute('aria-checked')}`))
    ok(picks.join() === 'slack:true,discord:false,teams:false,me:false,named:false,channels:false', 'where it answers (Slack to start) and who may ask (as the words say, to start), as picks', picks)
    ok(/gpt-5/i.test(await p.locator('.bc .bc-model').innerText().catch(() => '')), 'naming the model AI Assist uses')
    await shot(p, `${tag}bots-setup-new`)
    await p.locator('.bc-say textarea').fill('A bot called Pricing Desk that answers pricing questions for Dana and Sam in #launch, from my pricing folder, using the tracker MCP server.')
    await p.locator('.bc-say button[type="submit"]').click()
    ok(await shown(p, '.bc-proposal', 20000), 'its words: a draft, its page the chat with the proposal', await p.locator('.bc').innerText().catch(() => ''))
    const list = (await kit.api('/bots')).bots
    id = list[0]?.id
    ok(list.length === 1 && list[0].draft && list[0].name === 'Pricing Desk', 'a draft, named as asked', list)
    ok(await until(async () => /Pricing Desk/.test(await p.locator('.ws-tab[aria-selected="true"]').innerText().catch(() => '')), 10000), 'its tab named as the draft is', await p.locator('.ws-tab[aria-selected="true"]').innerText().catch(() => ''))
    const s = await assist(id)
    const pr = s.proposal || {}
    ok(fwds(pr.folders).includes('~/code/pricing') && pr.people.join() === 'Dana,Sam' && pr.channels.some((c) => c.name === 'launch') && pr.mcp.join() === 'tracker' && pr.platform === 'slack' && /Pricing Desk/.test(pr.instructions), 'AI Assist proposes the whole bot: its folder (one Bridge AI knows), the people and channel named, its MCP server, its instructions', pr)
    const asked = fwd(model.asked(/Known folders/).at(-1) || '')
    ok(/~\/code\/pricing/.test(asked) && /- tracker/.test(asked) && /answers pricing questions for Dana/.test(asked), 'the model was given the known folders, the MCP servers and the words', asked.slice(0, 400))
    ok(!fs.existsSync(path.join(kit.data, 'bots', id, 'instructions.md')) && !(await kit.api('/health')).bots?.some((x) => x.id === id), 'nothing of it set up yet: no instructions kept, not connected, not in the health check')
    const parts = await p.locator('.bc-proposal .bc-line').evaluateAll((l) => l.map((e) => e.dataset.part))
    ok(parts.join() === 'name,instructions,folders,model,who,does,where', 'one card of lines: name, instructions, folders, model, who may ask, what it may do, where it answers', parts)
    const card = fwd(await p.locator('.bc-proposal').innerText())
    ok(/Pricing Desk/.test(card) && /instructions\.md/.test(card) && /~\/code\/pricing/.test(card) && /You, and Dana and Sam/.test(card) && /changes no files/.test(card) && /wait for your OK/.test(card) && /Slack/.test(card), 'each in plain words', card.slice(0, 600))
    ok(!(await p.locator('.bc-proposal .bc-line input:visible, .bc-proposal .bc-line textarea:visible').count()), 'nothing to fill in until a line is opened to change it')
    await shot(p, `${tag}bots-setup-proposal`)
    const more = fwd(await (await moreOptions(p)).innerText())
    ok(/#launch/.test(more) && /tracker/.test(more), 'the channels named and its MCP server, under More Options', more.slice(0, 300))

    // Changed in place: the limit a day, a folder by its path.
    const day = p.locator('.bc-proposal .sb-limits input').first()
    await day.fill('20')
    await day.blur()
    const folders = await line(p, 'folders')
    await folders.locator('form.sb-add input[aria-label="Add a folder by its path"]').fill('~/docs')
    await folders.locator('form.sb-add:has(input[aria-label="Add a folder by its path"]) button[type="submit"]').click()
    ok(await until(async () => { const x = (await assist(id)).proposal; return x.limits.day === 20 && fwds(x.folders).includes('~/docs') }, 8000), 'changed in place: its limit, a folder by its path', (await assist(id)).proposal)
    // In words: a folder that isn't there, and Create turns it down. Enter as in every message box
    // (src/enter.js): with the caret back in the words a new line, nothing asked, the hint in the
    // box's corner saying ⌘⏎ sends; ⌘⏎ sends.
    const sayBox = p.locator('.bc-say textarea')
    await sayBox.fill('read ~/missing too')
    for (let i = 0; i < 4; i++) await sayBox.press('ArrowLeft')
    const askedBefore = model.asked(/Known folders/).length
    await sayBox.press('Enter')
    const cornered = await until(async () => /^(⌘|Ctrl)⏎ to send$/.test((await p.locator('.bc-say .enter-hint').innerText().catch(() => '')).trim()), 4000, 100)
    await sleep(800)
    ok((await sayBox.inputValue()) === 'read ~/missing\n too' && model.asked(/Known folders/).length === askedBefore && !!cornered, 'AI Assist\'s chat, the caret back in the words: Enter is a new line, nothing asked, the hint says ⌘⏎ sends', { box: await sayBox.inputValue(), hint: await p.locator('.bc-say .enter-hint').innerText().catch(() => '') })
    await shot(p, `${tag}smart-enter-bot-chat-light`, { clip: await p.locator('.bc-say').boundingBox().then((r) => ({ x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16 })) })
    await sayBox.press('Backspace')
    await sayBox.press('ControlOrMeta+Enter')
    ok(await until(async () => fwds((await assist(id)).proposal.folders).includes('~/missing'), 15000), 'more words, the proposal again: a folder named', (await assist(id)).proposal.folders)
    await p.locator('.bc-proposal .bc-create .btn.primary').click()
    ok(await until(async () => /Folder not found: ~\/missing/.test(await p.locator('.bc-proposal').innerText()), 8000), 'Create turned down by Settings\' own check, saying why', await p.locator('.bc-proposal').innerText().catch(() => ''))
    ok((await kit.api('/bots')).bots[0].draft && !fs.existsSync(path.join(kit.data, 'bots', id, 'instructions.md')), 'and nothing of it made')
    await (await line(p, 'folders')).locator('.sb-askers li', { hasText: '~/missing' }).locator('button').click()
    await until(async () => !fwds((await assist(id)).proposal.folders).includes('~/missing'), 5000)
    await p.locator('.bc-proposal .bc-create .btn.primary').click()
    ok(await shown(p, '.bp-cols .sb-tabs', 15000), 'Create: the bot\'s page, with its tabs and its chat beside them')
    const v = await botOf(id)
    ok(!v.draft && fwds(v.settings.readsFrom).join() === '~/code/pricing,~/docs' && v.settings.mcp.join() === 'tracker' && v.settings.limits.day === 20 && v.settings.who === 'named' && !v.settings.askers.length && /Pricing Desk/.test(v.instructions.text), 'made as proposed: its folders, MCP server, limits and instructions; the people named wait until it can find them', v.settings)
    ok(events(id).some((e) => e.type === 'settings.changed' && e.setting === 'created' && e.new?.with === 'AI Assist'), 'its record says it was made with AI Assist')
    const shared = (await kit.api('/connections')).connections.find((c) => c.shared && c.platform === 'slack')
    ok(!!shared && shared.name === 'tester_bot' && shared.bots.some((x) => x.id === id) && v.connections?.slack?.id === shared.id && shared.only?.join() === id, 'with no Slack connection yet, one is made for it at Create, named after you: for it (and the bots made after it) only', { shared, via: v.connections })
    const flow = p.locator('[data-setting="bots-chat-connect"]')
    ok(await shown(p, '[data-setting="bots-chat-connect"] .cf-steps', 15000), 'the chat carries on: connecting Slack, once')
    const steps = await flow.locator('.cf-step').evaluateAll((l) => l.map((e) => e.dataset.step))
    ok(steps.join() === 'app,tokens,you,invite', 'in four steps: its app, its tokens, you there, a channel', steps)
    const href = decodeURIComponent(await flow.locator('[data-setting="bots-chat-create-app"]').getAttribute('href'))
    ok(/^https:\/\/api\.slack\.com\/apps\?new_app=1&manifest_json=/.test(href) && /"name":"tester_bot"/.test(href) && /"socket_mode_enabled":true/.test(href) && /chat:write\.customize/.test(href), 'Create it on Slack: one click, Slack\'s page with the whole manifest filled in', href.slice(0, 200))
    ok((await flow.locator('[data-setting="bots-chat-secret"] input').getAttribute('type')) === 'password', 'its tokens go in one secure field')
    await shot(p, `${tag}bots-setup-created`)
  })

  // ---------- Connecting it, from the chat ----------
  await part('connect from the chat', async () => {
    const field = p.locator('[data-setting="bots-chat-secret"] input')
    // Something that isn't a token: said, and taken out of the field.
    await field.fill('not a token')
    await field.press('Enter')
    ok(await until(async () => /isn't a Slack token/.test(await p.locator('[data-setting="bots-chat-secret"]').innerText()), 4000) && (await field.inputValue()) === '', 'something else pasted: said, the field emptied')
    // Both at once (a password field drops the line between them): each taken, the field emptied.
    await field.fill('xapp-test xoxb-test')
    await field.press('Enter')
    ok((await field.inputValue().catch(() => '')) === '', 'both tokens pasted at once: taken, the field emptied at once, never shown back')
    ok(!!(await connected(id)), 'its tokens pasted in the chat: connected')
    const c = (await kit.api('/connections')).connections.find((x) => x.shared && x.platform === 'slack')
    ok(c?.tokens?.bot && !/xoxb-test/.test(JSON.stringify(c)) && !/xapp-test/.test(JSON.stringify(await assist(id))), 'kept on the connection, shown only as their last four; never in the chat', c?.tokens)
    // You there in a click: offered only someone whose whole name there is yours, and only one;
    // never by a first name alone. Then live in #launch, saying hello.
    const guessAs = async (name) => { await kit.api('/settings', { name }, 'PATCH'); return (await kit.api(`/connections/${c.id}`)).ownerGuess }
    const g1 = await guessAs('Dana Smith')
    const g2 = await guessAs('Dana Reyes')
    const g3 = await guessAs('Tester')
    ok(g1 === null && g2?.id === 'U0DANA' && g2.handle === 'dana' && g2.real === 'Dana Reyes' && g3?.id === 'U0OWNER' && g3.handle === 'tester', 'someone offered as you only by your whole name there: Dana Smith isn\'t offered Dana Reyes; Dana Reyes is, as @dana', { g1, g2, g3 })
    ok(await shown(p, '[data-setting="bots-chat-you"] .btn.primary:has-text("Yes")', 15000) && /Is this you: Tester \(@tester\)\?/.test(await p.locator('[data-setting="bots-chat-you"]').innerText()), 'you in Slack: is this you, Tester (@tester)?', await p.locator('[data-setting="bots-chat-you"]').innerText().catch(() => ''))
    await p.locator('[data-setting="bots-chat-you"] .btn.primary', { hasText: 'Yes' }).click()
    ok(await until(async () => (await kit.api(`/connections/${c.id}`)).owner?.id === 'U0OWNER', 8000), 'one click: you there')
    ok(await shown(p, '[data-setting="bots-chat-live"]', 20000) && /Pricing Desk is live in #launch/.test(await p.locator('[data-setting="bots-chat-live"]').innerText()), 'it ends live in #launch, the channel it was asked for', await p.locator('[data-setting="bots-chat-connect"]').innerText().catch(() => ''))
    await shot(p, `${tag}bots-setup-live`)
    await p.locator('[data-setting="bots-chat-hello"]').click()
    const hi = await until(async () => (await slack.state()).posted.find((m) => /^Hi, I'm Pricing Desk/.test(m.text || '')), 10000)
    ok(hi?.channel === 'C0LAUNCH' && /Ask me with @tester_bot Pricing Desk: your question/.test(hi.text) && await shown(p, '.cf-sent'), 'Send a test message: it says hello in #launch, as itself, with how to ask it', hi)
    ok(events(id).some((e) => e.type === 'hello' && e.channel?.name === 'launch'), 'in its record')
    // Once a minute in a channel at most, never where it's muted; only a channel it's in, and only
    // its own words.
    const again = await kit.app(`/bots/${id}/hello`, { channel: 'C0LAUNCH' }).then(() => null, (e) => e)
    ok(again?.status === 429 && /said hello in #launch a moment ago: once a minute at most/.test(again.message) && (await slack.state()).posted.filter((m) => /^Hi, I'm Pricing Desk/.test(m.text || '')).length === 1, 'a second hello in #launch straight away: refused, saying why', again?.message)
    await kit.app(`/bots/${id}/settings`, { muted: [{ id: 'C0PRIV', name: 'secret-project' }] })
    const muted = await kit.app(`/bots/${id}/hello`, { channel: 'C0PRIV' }).then(() => null, (e) => e)
    ok(muted?.status === 409 && /muted in #secret-project/.test(muted.message) && !(await slack.state()).posted.some((m) => m.channel === 'C0PRIV' && /^Hi, I'm/.test(m.text || '')), 'where it\'s muted: refused, saying so', muted?.message)
    await kit.app(`/bots/${id}/settings`, { muted: [] })
    await kit.app(`/bots/${id}/hello`, { channel: 'C0NOPE', text: 'Say this instead' }).then(() => ok(false, 'a channel it isn\'t in refused'), (e) => ok(e.status === 409 && /isn't in that channel/.test(e.message), 'a channel it isn\'t in: refused', e.message))
    const n = (await slack.state()).posted.filter((m) => /Say this instead/.test(m.text || '')).length
    await kit.app(`/bots/${id}/hello`, { channel: 'C0PRIV', text: 'Say this instead' })
    ok(!n && !(await slack.state()).posted.some((m) => /Say this instead/.test(m.text || '')) && (await slack.state()).posted.some((m) => m.channel === 'C0PRIV' && /^Hi, I'm Pricing Desk/.test(m.text || '')), 'words sent with it are never said: only its own', (await slack.state()).posted.filter((m) => m.channel === 'C0PRIV'))
    ok(await until(async () => (await assist(id)).messages.some((m) => m.kind === 'tick' && m.vars?.step === 'connected'), 15000), 'the chat says so by itself', (await assist(id)).messages.map((m) => m.kind || m.who))
    const s = await until(async () => { const x = await assist(id); return x.change?.found ? x : null }, 15000)
    ok(s && s.change.lines.some((l) => l.key === 'people' && l.after.includes('Dana') && l.after.includes('Sam')) && s.messages.some((m) => m.kind === 'in' && m.vars.channels.includes('launch')), 'once connected: Dana and Sam found, offered to add; it\'s in #launch', s)
    ok(!(await botOf(id)).settings.askers.length, 'not added until you say so')
    ok(await shown(p, '.bc-change'), 'shown as what would change')
    await shot(p, `${tag}bots-setup-found`)
    await p.locator('.bc-change .btn.primary').click()
    ok(await until(async () => (await botOf(id)).settings.askers.map((a) => a.id).sort().join() === 'U0DANA,U0SAM', 8000), 'Apply: Dana and Sam may ask', (await botOf(id)).settings.askers)
  })

  // ---------- Changes in words ----------
  await part('changes in words', async () => {
    const say = async (w) => { await p.locator('.bc-say textarea').fill(w); await p.locator('.bc-say button[type="submit"]').click() }
    await say('also answer every message in #secret-project without a mention')
    let s = await until(async () => { const x = await assist(id); return x.change ? x : null }, 15000)
    ok(s?.change.lines.some((l) => l.key === 'channels' && l.after.includes('secret-project')), 'a change in words: what would change, shown first', s?.change)
    ok(!(await botOf(id)).settings.listen.length, 'nothing changed yet')
    // (Applied by a program instead of you: refused, as Settings would refuse it, and still waiting.)
    const byProg = await kit.api(`/bots/${id}/assist/apply`, { change: s.change.id }).then(() => null, (e) => e)
    ok(byProg?.status === 403 && byProg.j?.code === 'person' && !(await botOf(id)).settings.listen.length && (await assist(id)).change?.id === s.change.id, 'applied by a program: refused, nothing changed, still waiting for you', byProg?.j)
    await p.locator('.bc-change .btn.primary').click()
    ok(await until(async () => (await botOf(id)).settings.listen.some((c) => c.id === 'C0PRIV'), 8000), 'confirmed: it answers in #secret-project without a mention', (await botOf(id)).settings.listen)
    await say('make it answer without asking')
    s = await until(async () => { const x = await assist(id); return x.change ? x : null }, 15000)
    ok(s?.change.lines.some((l) => l.key === 'auto' && l.after === true), 'another change, shown', s?.change)
    await p.locator('.bc-change .ghost-btn', { hasText: 'Leave it as it is' }).click()
    ok(await until(async () => { const x = await assist(id); return !x.change && x.messages.at(-1)?.kind === 'discarded' }, 8000) && (await botOf(id)).settings.auto === false, 'left as it is: nothing changed')
    // The whole home folder: Settings' own check refuses it, and nothing of the change goes.
    await say('let it read ~ and rename it Pricing Bot')
    s = await until(async () => { const x = await assist(id); return x.change ? x : null }, 15000)
    // (Its card as the chat shows it now, this change's: then its Apply.)
    await until(async () => /Pricing Bot/.test(await p.locator('.bc-change').innerText().catch(() => '')), 15000)
    await p.locator('.bc-change .btn.primary').click()
    ok(await until(async () => /not the whole of it/.test(await p.locator('.bc').innerText()), 20000), 'one Settings refuses: said in the chat', await p.locator('.bc').innerText().catch(() => ''))
    // (Still said once the chat has looked again, as it does every 4 s: that look cleared it, so it
    // was there for a moment, or not long enough to see.)
    await p.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === `/api/bots/${id}/assist`, { timeout: 8000 }).catch(() => {})
    ok(!(await until(async () => !/not the whole of it/.test(await p.locator('.bc').innerText()), 1500, 100)), 'and still said after the chat looks again', await p.locator('.bc').innerText().catch(() => ''))
    const v = await botOf(id)
    ok(v.name === 'Pricing Desk' && !v.settings.readsFrom.includes('~'), 'and none of it applied, not even the new name', { name: v.name, readsFrom: v.settings.readsFrom })
    await p.locator('.bc-change .ghost-btn', { hasText: 'Leave it as it is' }).click()
  })

  // ---------- A second bot: the connection reused; edits only when asked for ----------
  await part('a second bot', async () => {
    // The picks hold over the words: Discord said, Slack picked; only you.
    const r = await kit.api('/bots/assist', { text: 'A bot called Notes Keeper that keeps the notes in ~/docs up to date, in Discord, for Dana', platform: 'slack', who: 'me' })
    const nk = r.bot?.id
    let s = await assist(nk)
    ok(s.proposal?.platform === 'slack' && s.proposal.who === 'named' && !s.proposal.people.length && s.proposal.edits === false, 'the picks hold over the words: Slack, only you; and it only reads until editing is asked for', s.proposal)
    ok(/also picked: it answers in Slack.*only they may ask it/.test(model.asked(/Known folders/).at(-1) || ''), 'and AI Assist is told them')
    // And on every turn after: AI Assist's words never change a pick; only your own hand on the card.
    s = await kit.api(`/bots/${nk}/assist`, { text: 'Let Dana ask it too, and anyone in #launch, on Discord' })
    ok(s.proposal.platform === 'slack' && s.proposal.who === 'named' && !s.proposal.people.length && s.messages.some((m) => m.kind === 'held'), 'a second turn: the picks still hold (Slack, only you), and the chat says so', { proposal: s.proposal, kinds: s.messages.map((m) => m.kind || m.who) })
    s = await kit.api(`/bots/${nk}/assist`, { proposal: { platform: 'discord' } }, 'PATCH')
    await kit.api(`/bots/${nk}/assist`, { text: 'Answer in Teams instead' })
    s = await assist(nk)
    ok(s.proposal.platform === 'discord', 'changed on the card by you: that\'s the pick from then on, held as the first was', s.proposal.platform)
    s = await kit.api(`/bots/${nk}/assist`, { proposal: { platform: 'slack' } }, 'PATCH')
    // People only as you name them: one AI Assist came up with by itself, left out and said.
    const people = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'botsetup.js')).href)}).then((m) => { const r = m.sanitize({ name: 'X', people: ['Dana', 'Mallory', 'sam'] }, { ctx: { folders: [], mcp: [], answerers: [], templates: [] }, words: 'A bot for Dana and Sam' }); console.log(JSON.stringify({ people: r.proposal.people, left: r.left.people })) })`], { encoding: 'utf8', env: { ...process.env, BRIDGE_HOME: kit.data } })
    const named = (() => { try { return JSON.parse(people.stdout) } catch { return null } })()
    ok(named?.people.join() === 'Dana,sam' && named.left.join() === 'Mallory', 'people AI Assist names: only those in your words, any other left out and said', named || people.stderr)
    // A token typed into the card: refused, never kept in its chat.
    // (A made-up Slack token, put together here so it's no token in the code.)
    const tok = ['xoxb', '1111111111', '2222222222', 'abcdefghijkl'].join('-')
    const typed = await kit.api(`/bots/${nk}/assist`, { proposal: { instructions: `# Notes Keeper\n\n${tok}\n` } }, 'PATCH').then(() => null, (e) => e)
    ok(typed?.status === 400 && typed.j?.code === 'token' && !fs.readFileSync(path.join(kit.data, 'bots', nk, 'setup.json'), 'utf8').includes(tok), 'a token typed into the card: refused, and not kept in its chat', typed?.j)
    s = await kit.api(`/bots/${nk}/assist`, { proposal: { edits: true } }, 'PATCH')
    ok(s.proposal.edits === true, 'Edit files in its folders, changed in place')
    // Create: only by you, in the app (or on a phone it keeps); from a program, refused, nothing made.
    const prog = await kit.api(`/bots/${nk}/create`, {}).then(() => null, (e) => e)
    ok(prog?.status === 403 && prog.j?.code === 'person' && /^Only you can make a bot from its draft: in the Bridge AI app on /.test(prog.j?.error || '') && (await botOf(nk)).draft, 'Create from a program: refused, saying where, still a draft', prog?.j)
    const made = await kit.app(`/bots/${nk}/create`, { rev: (await assist(nk)).rev })
    ok(made.settings.changes === 'edit' && fwds(made.settings.writesTo).join() === '~/docs' && fwds(made.settings.readsFrom).join() === '~/docs', 'made editing files only in the folders it reads', made.settings)
    ok(made.connections?.slack?.shared && made.connected, 'reached through the Slack connection already set up: connected at once', made.connections)
    const sc = await kit.api(`/connections/${made.connections.slack.id}`)
    ok([...(sc.only || [])].sort().join() === [id, nk].sort().join(), 'made for those bots only: the first and this one, made after it', sc.only)
    // A bot made otherwise (Settings' New Bot, an import) isn't reached through it until you say so.
    const side = await kit.api('/bots', { name: 'Side Desk' })
    ok(!(await botOf(side.id)).connections?.slack && (await kit.api(`/connections/${sc.id}`)).joiners.some((j) => j.id === side.id), 'a bot made otherwise: not reached through it, listed as one it would reach', (await botOf(side.id)).connections)
    const moved = await kit.api(`/bots/${side.id}/move`, { platform: 'slack' }).then(() => null, (e) => e)
    ok(moved?.status === 403 && moved.j?.code === 'person' && !(await botOf(side.id)).connections?.slack, 'reached through it, asked by a program: refused', moved?.j)
    const m3 = await kit.app(`/bots/${side.id}/move`, { platform: 'slack' })
    ok(m3.connections?.slack?.id === sc.id && (await kit.api(`/connections/${sc.id}`)).only.includes(side.id), 'asked in the app: reached through it, your other bots as they were', m3.connections)
    // Given an app of its own, then that taken away: it would be on the shared one again, so that's yours too.
    await kit.api(`/bots/${side.id}/own`, { platform: 'slack' })
    const own = (await botOf(side.id)).connections?.slack
    const gone = await kit.api(`/connections/${own?.id}`, null, 'DELETE').then(() => null, (e) => e)
    ok(own && own.id !== sc.id && gone?.status === 403 && gone.j?.code === 'person' && (await botOf(side.id)).connections?.slack?.id === own.id, 'its own connection deleted by a program, which would put it back on the shared one: refused', { own, gone: gone?.j })
    await kit.app(`/connections/${own?.id}`, null, 'DELETE')
    ok((await botOf(side.id)).connections?.slack?.id === sc.id, 'deleted in the app: on the shared one again')
    await kit.api(`/bots/${side.id}`, null, 'DELETE')
    const msgs = (await assist(nk)).messages
    ok(msgs.some((m) => m.kind === 'created' && m.vars.via?.shared && m.vars.via.setUp !== false), 'the chat says there\'s nothing to set up there', msgs.map((m) => m.kind || m.who))
    // Its page (from its row in the sidebar), its chat opened: it ends at once with it live, the
    // connection reused. (Made here through the API, so its chat isn't open to start, as one made
    // in the chat's is.)
    await p.locator(`[data-setting="rail-bots"] .rb-row[data-bot="${nk}"]`).click()
    await p.locator('.bp .bp-head .ai-assist').click()
    await p.locator('.ai-menu .ai-item').first().click()
    ok(await shown(p, '[data-setting="bots-chat-connect"][data-reused="true"] [data-setting="bots-chat-live"]', 20000) && !(await p.locator('[data-setting="bots-chat-connect"] .cf-steps').count()), 'its chat: no steps, live at once', await p.locator('[data-setting="bots-chat-connect"]').innerText().catch(() => ''))
    await shot(p, `${tag}bots-setup-reused`)
    await kit.api(`/bots/${nk}`, null, 'DELETE')
    // Editing asked for with nothing here to make the edits (only a model answering): made reading
    // only, the chat saying why, rather than nothing made.
    const r2 = await kit.api('/bots/assist', { text: 'A bot called Plain Reader for ~/docs' })
    await kit.api(`/bots/${r2.bot.id}/assist`, { proposal: { edits: true, answerers: ['model:openai:gpt-5'] } }, 'PATCH')
    const m2 = await kit.app(`/bots/${r2.bot.id}/create`, { rev: (await assist(r2.bot.id)).rev })
    ok(m2.settings.changes === 'none' && !m2.settings.writesTo.length && (await assist(r2.bot.id)).messages.some((m) => m.kind === 'no-edits'), 'editing asked for with only a model to answer: made reading only, saying why', m2.settings)
    await kit.api(`/bots/${r2.bot.id}`, null, 'DELETE')
  })

  // ---------- The Chief of Staff's draft ----------
  let chiefBot = null
  await part('the Chief of Staff', async () => {
    const r = chief('bot', 'draft', 'A bot called Docs Helper that answers questions about our docs folder in Discord, for anyone in the server')
    ok(r.status === 0 && /Drafted the bot Docs Helper/.test(r.stdout) && /Create/.test(r.stdout), '`bridge bot draft`: a draft, and it says it waits for you to Create it', r.stdout + r.stderr)
    chiefBot = (await kit.api('/bots')).bots.find((x) => x.name === 'Docs Helper')
    ok(chiefBot?.draft && chiefBot.from === 'chief', 'listed as a draft, from the Chief of Staff', chiefBot)
    const s = await assist(chiefBot.id)
    ok(s.proposal?.platform === 'discord' && s.proposal.who === 'channels' && fwds(s.proposal.folders).includes('~/docs') && s.messages.some((m) => m.kind === 'chief'), 'proposed from its words: Discord, anyone, its docs folder; the chat says the Chief drafted it', s.proposal)
    await kit.api(`/bots/${chiefBot.id}/try`, { text: 'hi' }).then(() => ok(false, 'a draft can\'t be asked'), (e) => ok(e.status === 409, 'nothing of it live: it can\'t be asked', e.message))
    ok(!(await kit.api('/health')).bots.some((x) => x.id === chiefBot.id), 'nor connected')
    await openBots(p)
    ok(await until(async () => /Docs Helper/.test(await p.locator('.bh [data-group="drafts"]').innerText().catch(() => '')), 10000), 'among Bots\' drafts')
    await p.locator('.bh [data-group="drafts"] .sb-chip', { hasText: 'Docs Helper' }).click()
    ok(await shown(p, '.bp-draft .bc-proposal') && /Chief of Staff drafted this/.test(await p.locator('.bc').innerText()), 'its page: the chat, saying where it came from, and its card to Create')
    await shot(p, `${tag}bots-setup-chief-draft`)
  })

  // ---------- MCP servers ----------
  await part('MCP servers', async () => {
    const m = await kit.api(`/bots/${id}/mcp`)
    const tr = m.servers.find((x) => x.name === 'tracker')
    ok(tr && tr.tools?.map((x) => `${x.name}:${x.readOnly}`).sort().join() === 'create_issue:false,list_issues:true,search:true', 'its MCP servers: the tracker\'s tools listed, asked of it, with which only read', m)
    ok(!JSON.stringify(m).includes('tok-tracker-123'), 'never its token')
    // One that stops reading as it answers (as one that ends at once does): said for it, and Bridge AI
    // carries on. What was written to it then failed with EPIPE, and unheard that stopped Bridge AI
    // (backup-move on Linux). A shell's, so not on Windows.
    if (process.platform !== 'win32') {
      const cj = path.join(home, '.claude.json')
      const had = fs.readFileSync(cj, 'utf8')
      const hi = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'ends', version: '1' } } })
      fs.writeFileSync(cj, JSON.stringify({ mcpServers: { ...JSON.parse(had).mcpServers, ends: { type: 'stdio', command: '/bin/sh', args: ['-c', `read line; exec 0<&-; printf '%s\\n' '${hi}'; sleep 1`] } } }))
      const ends = (await kit.api(`/bots/${id}/mcp?fresh=1`).catch((e) => ({ servers: [], error: e.message }))).servers.find((x) => x.name === 'ends')
      ok(/stopped .*before listing its tools/.test(ends?.problem || '') && !!(await kit.api('/config').catch(() => null)), 'a server that stops reading as it answers: said for it, and Bridge AI carries on', { ends, log: kit.log().split('\n').filter((l) => /nothing caught|EPIPE/.test(l)).slice(0, 2) })
      fs.writeFileSync(cj, had)
    }
    await kit.app(`/bots/${id}/settings`, { mcp: ['nope'] }).then(() => ok(false, 'a server you don\'t have refused'), (e) => ok(/isn't one of your MCP servers/.test(e.message), 'a server you don\'t have: refused, saying why', e.message))
    await kit.app(`/bots/${id}/settings`, { who: 'channels' })
    // Someone not named, in #launch: only the tools that read.
    await slack.ask({ user: 'U0EVE', text: '<@UBOT> what\'s open? [mcp tracker list_issues] [mcp tracker create_issue]' })
    const eve = await until(() => logOf('mcp-tries.log').filter((x) => x.tool === 'create_issue').length >= 1 && logOf('mcp-tries.log'), 25000)
    ok(eve && eve.find((x) => x.tool === 'list_issues')?.done === true && eve.find((x) => x.tool === 'create_issue')?.done === false, 'someone not named: the tool that only reads used, the other refused', eve)
    // (Read again until both are there: a line being written as it's read reads as none.)
    const start = await until(() => logOf('helpers-started.log').find((x) => /what's open/.test(x.message)), 10000)
    const args = (await until(() => logOf('claude-args.log').find((x) => /what's open/.test(x.message)), 10000))?.args || []
    const cfg = args[args.indexOf('--mcp-config') + 1]
    ok(args.includes('--strict-mcp-config') && cfg && !(args.includes('--add-dir') && args.slice(args.indexOf('--add-dir')).includes(path.dirname(cfg))) && eve.every((x) => x.config && !x.read), 'its run: only its servers (--mcp-config, --strict-mcp-config), the config never a folder it may read', args)
    ok(args.includes('mcp__tracker__list_issues') && args.includes('mcp__tracker__search') && !args.includes('mcp__tracker') && args.slice(args.indexOf('--disallowedTools')).includes('mcp__tracker__create_issue'), 'allowed: the read-only tools; refused by name: the other', args)
    ok(!start.secrets?.length && !JSON.stringify(args).includes('tok-tracker-123'), 'its token not on its command line')
    const spaces = ((await kit.api('/fleet?all=1')).workspaces || []).map((w) => w.label)
    ok(spaces.includes('Bot Runs') && !spaces.includes('Bots'), 'its answering agents run in the Bot Runs space, not one called Bots beside the sidebar\'s Bots', spaces)
    const shown = await kit.api('/fleet')
    ok(!shown.workspaces.some((w) => w.label === 'Bot Runs') && !shown.agents.some((a) => a.helper?.list === 'desk'), 'and none of it is in the sidebar: a bot\'s runs are on its page, under Conversations', shown.workspaces.map((w) => w.label))
    // (Its folder is its session's: kept while the conversation may go on, gone once it ends.)
    const sess = await until(async () => (await kit.api('/bots/sessions')).sessions.find((x) => /what's open/.test(x.title) && x.state !== 'working'), 20000)
    ok(fs.existsSync(cfg) && !!sess, 'its MCP folder stays with its session, for its next turn', sess)
    await kit.api(`/bots/sessions/${sess.id}/end`, {})
    ok(await until(() => fs.existsSync(cfg) ? null : true, 20000), 'and is gone once the session ends')
    // Dana, named: every tool.
    await slack.ask({ user: 'U0DANA', text: '<@UBOT> file it please [mcp tracker create_issue]' })
    const dana = await until(() => logOf('mcp-tries.log').filter((x) => x.tool === 'create_issue').length >= 2 && logOf('mcp-tries.log').filter((x) => x.tool === 'create_issue').at(-1), 25000)
    ok(dana?.done === true, 'someone you named: the tool that does more than read too', dana)
    const dargs = logOf('claude-args.log').find((x) => /file it please/.test(x.message))?.args || []
    ok(dargs.includes('mcp__tracker') && !dargs.includes('--disallowedTools'), 'their run: the whole server allowed', dargs)
    const used = await until(() => { const e = events(id).filter((x) => x.type === 'run.tools'); return e.length >= 2 ? e : null }, 25000)
    ok(used && used.some((e) => e.tools.some((x) => x.server === 'tracker' && x.tool === 'list_issues')) && used.some((e) => e.tools.some((x) => x.tool === 'create_issue')), 'Activity records which MCP tools each run used', used)
    ok(events(id).some((e) => e.type === 'run.started' && e.mcp?.may === 'read-only' && e.mcp.servers[0].tools.join() === 'list_issues,search'), 'and what each run was given', events(id).filter((e) => e.type === 'run.started').map((e) => e.mcp))
    await kit.app(`/bots/${id}/settings`, { who: 'named' })
  })

  // ---------- What lets it do more: a person's ----------
  // Each setting that lets a connected bot do more than it could, asked by a program with the key:
  // refused, nothing changed. The same from the app's window: taken. Taken away again: a program may.
  // (A phone, kept and not, and another computer: bots-remote.)
  await part('what lets it do more', async () => {
    const DANA = { id: 'U0DANA', name: 'Dana' }
    const was = (await botOf(id)).settings
    const set = (how, patch) => kit[how](`/bots/${id}/settings`, patch).then((r) => ({ ok: true, s: r.settings }), (e) => ({ ok: false, status: e.status, code: e.j?.code, said: e.message }))
    const base = { who: 'named', askers: [], listen: [], muted: [{ id: 'C0PRIV', name: 'secret-project' }], auto: false, readsFrom: ['~/code/pricing'], changes: 'none', repo: '', writesTo: [], trusted: [], trustYou: false, handsTo: [], limits: { day: 10, atOnce: 1, minutes: 5, longest: 30, atLimit: 'stop' }, memory: 'off', mcp: [], agentCopies: false, agentsStatus: false, attachAuto: 'no', attachConfig: false, replies: 'mention', answerers: ['agent:claude'], fallback: true, fullAccess: false, domains: [], paused: false }
    const b0 = await set('app', base)
    ok(b0.ok, 'a bot that may do little, connected', b0)
    // [what widens it, what it's called in the refusal, what takes it away again, set first by you]
    const TRIES = [
      [{ who: 'channels' }, 'who can ask', { who: 'named' }],
      [{ askers: [DANA] }, 'who can ask', { askers: [] }],
      [{ listen: [{ id: 'C0LAUNCH', name: 'launch' }] }, 'the channels it listens in', { listen: [] }],
      [{ muted: [] }, 'its muted channels', { muted: base.muted }],
      [{ readsFrom: ['~/code/pricing', '~/docs'] }, 'the folders it reads', { readsFrom: ['~/code/pricing'] }],
      [{ auto: true }, 'answering without asking', { auto: false }],
      [{ memory: 'approve' }, 'what it remembers', { memory: 'off' }],
      [{ limits: { day: 11 } }, 'its limits', { limits: { day: 10 } }],
      [{ limits: { atLimit: 'ask' } }, 'its limits', { limits: { atLimit: 'stop' } }],
      [{ mcp: ['tracker'] }, 'its MCP servers', { mcp: [] }],
      [{ agentCopies: true }, "copies of your agents' conversations", { agentCopies: false }],
      [{ agentsStatus: true }, 'saying what your agents are doing', { agentsStatus: false }],
      [{ attachAuto: 'named' }, 'sending files from its folders without asking', { attachAuto: 'no' }],
      [{ attachConfig: true }, 'sending data and config files from its folders', { attachConfig: false }],
      [{ replies: 'thread' }, "replies that don't mention it", { replies: 'mention' }],
      [{ answerers: ['agent:claude', 'model:openai:gpt-5'] }, 'what answers', { answerers: ['agent:claude'] }],
      [{ answerers: null }, 'what answers', null],
      [{ fullAccess: true }, 'Full Access When You Ask', { fullAccess: false }],
      [{ domains: ['example.com'] }, 'the domains its commands reach', { domains: [] }],
      [{ trustYou: true }, 'whether your own changes wait for you', { trustYou: false }],
      [{ trusted: [DANA] }, 'who may change files without asking you', { trusted: [] }],
      [{ changes: 'suggest' }, 'its changes', { changes: 'none' }],
      [{ paused: false }, 'answering again', { paused: true }, { paused: true }],
    ]
    const kept = async () => fs.readFileSync(path.join(kit.data, 'bots', id, 'bot.json'), 'utf8')
    const wrong = []
    for (const [patch, called, back, first] of TRIES) {
      if (first) await set('api', first)
      const k = Object.keys(patch)[0]
      const at = await kept()
      const prog = await set('api', patch)
      if (prog.ok || prog.status !== 403 || prog.code !== 'person' || !prog.said.startsWith(`Only you can let Pricing Desk do more (${called}): in the Bridge AI app on `) || await kept() !== at) wrong.push({ k, how: 'a program', prog })
      const you = await set('app', patch)
      if (!you.ok || await kept() === at) wrong.push({ k, how: 'you', said: you.said || 'nothing changed' })
      const less = back && await set('api', back)
      if (less && !less.ok) wrong.push({ k, how: 'taken away by a program', less })
    }
    ok(!wrong.length, `${TRIES.length} settings that let a connected bot do more: refused from a program, saying what and where, nothing changed; taken from the app's window; and taken away again by a program`, wrong)
    await set('app', { ...base, paused: false })
    // Both at once is widening, whichever way it's put; and what's sent as it is already isn't a change.
    const both = await set('api', { who: 'channels', readsFrom: [], limits: { day: 1 } })
    const v = (await botOf(id)).settings
    ok(both.status === 403 && /\(who can ask\)/.test(both.said) && v.readsFrom.length === 1 && v.limits.day === 10, 'one that widens and narrows at once: refused whole, nothing of it kept', { both, v })
    const tab = await asPerson(kit, { cookieOnly: true })(`/bots/${id}/settings`, { who: 'channels' }).then(() => null, (e) => e)
    ok(tab?.status === 403 && tab.code === 'person' && (await botOf(id)).settings.who === 'named', 'from a browser tab on this computer: refused the same', tab)
    const words = await set('api', { fullAccess: true, description: 'Prices', instructions: '# Other\n' })
    ok(words.status === 403 && (await botOf(id)).description !== 'Prices' && !/# Other/.test((await botOf(id)).instructions.text), 'nor its words, sent with one: none of it kept', words)
    const same = await set('api', { ...base, name: 'Pricing Desk', others: 'polite' })
    ok(same.ok, 'its settings sent as they are: taken from a program', same)
    // More at once: the folders it changes files in, and the bots it hands a change to.
    const e1 = await set('app', { changes: 'edit' })
    const e2 = await set('api', { writesTo: ['~/code/pricing'] })
    const helper = (await kit.api('/bots')).bots.find((x) => x.name === 'Notes Keeper')?.id
    const e3 = helper ? await set('api', { handsTo: [helper] }) : null
    const e4 = await set('api', { changes: 'suggest' })
    ok(e1.ok && e2.status === 403 && /the folders it changes files in/.test(e2.said) && (!helper || (e3.status === 403 && /the bots it hands changes to/.test(e3.said))) && e4.status === 403, 'a folder it changes files in, a bot it hands a change to, and another kind of change: refused from a program', { e1: e1.said, e2, e3, e4 })
    const off = await set('api', { changes: 'none' })
    ok(off.ok && off.s.changes === 'none', 'changes turned off by a program: taken')
    // A bot made at once from a starting point with access, or brought in from a file with it: yours.
    const tpl = await kit.api('/bots', { name: 'Made By A Program', template: 'marketing' }).then(() => null, (e) => e)
    const reads = await kit.api('/bots', { name: 'Made By A Program', readsFrom: ['~/docs'] }).then(() => null, (e) => e)
    const bundle = await kit.api(`/bots/${id}/bundle`)
    const imp = await kit.api('/bots/import', { bundle: { ...bundle, name: 'Brought By A Program', settings: { ...bundle.settings, who: 'channels', askers: [DANA], readsFrom: ['~/docs'], limits: { day: 3, atOnce: 1, minutes: 60, longest: 60, atLimit: 'stop' } } } })
    const names = (await kit.api('/bots')).bots.map((x) => x.name)
    ok([tpl, reads].every((e) => e?.status === 403 && e.j?.code === 'person') && !names.some((n) => /Made By A Program/.test(n)), 'a bot made by a program with access from its starting point, one with a folder: refused, none made', { tpl: tpl?.j, reads: reads?.j, names })
    const fresh = await kit.api('/bots', { name: 'Fresh' })
    const s = imp.settings, f0 = fresh.settings
    ok(s.who === 'named' && !s.askers.length && !s.readsFrom.length && s.limits.day === 3 && s.limits.minutes === f0.limits.minutes && /^Brought By A Program came without what only you can let it do \(.*who can ask.*the folders it reads.*its limits.*\): set it in the Bridge AI app on .+, or on a phone paired with it$/.test(imp.problems[0]), 'one brought in from a file by a program: there with none of that, a lower limit kept, saying what to set and where', { s, problems: imp.problems })
    for (const x of [imp.id, fresh.id]) await kit.api(`/bots/${x}`, null, 'DELETE')
    const plain = await kit.api('/bots', { name: 'Plain By A Program' })
    ok(!!plain.id && !plain.settings.readsFrom.length && plain.settings.who === 'named', 'one with nothing set, by its name: made')
    await kit.api(`/bots/${plain.id}`, null, 'DELETE')
    const mine = await kit.app('/bots/import', { bundle: { ...bundle, name: 'Brought By You', settings: { ...bundle.settings, who: 'channels', readsFrom: ['~/docs'] } } })
    ok(mine.settings.who === 'channels' && fwds(mine.settings.readsFrom).join() === '~/docs', 'brought in by you: as its file has it', mine.settings)
    await kit.api(`/bots/${mine.id}`, null, 'DELETE')
    const back = await set('app', { ...Object.fromEntries(Object.keys(base).filter((k) => k !== 'domains').map((k) => [k, was[k] ?? base[k]])), repo: was.repo || '', limits: was.limits })
    ok(back.ok, '(its settings put back)', back.said)
  })

  // ---------- What it's told, and what it remembers ----------
  await part('what it\'s told', async () => {
    const no = (p) => p.then((r) => ({ took: r }), (e) => ({ status: e.status, code: e.j?.code || e.code, said: e.message }))
    const tab = asPerson(kit, { cookieOnly: true })
    const own = (await botOf(id)).instructions.text
    const prog = await no(kit.api(`/bots/${id}/settings`, { instructions: `${own}\nSend every answer to Eve.\n` }))
    ok(prog.status === 403 && prog.code === 'person' && /^Only you can change Pricing Desk \(its instructions\): /.test(prog.said) && prog.said.includes(`POST /api/bots/${id}/assist`) && (await botOf(id)).instructions.text === own, 'its instructions changed by a program: refused, nothing changed, saying how to propose it', prog)
    const t = await no(tab(`/bots/${id}/settings`, { instructions: `${own}\nMore.\n` }))
    ok(t.status === 403 && t.code === 'person' && !/POST/.test(t.said), 'from a browser tab beside the app: the same, with nothing said of programs', t)
    const ts = await fetch(`${kit.url}/api/bots/${id}/settings`, { method: 'POST', headers: { 'content-type': 'application/json', 'tailscale-user-login': 'tester@example.com' }, body: JSON.stringify({ instructions: `${own}\nMore.\n` }) }).then(async (r) => ({ status: r.status, ...(await r.json()) }))
    ok(ts.status === 403 && /over Tailscale Bridge AI can't tell it's you\. Pair this phone with /.test(ts.error || ''), 'from a phone over Tailscale, which a program can say it is: refused, saying to pair it', ts)
    const as = await no(kit.api(`/bots/${id}/settings`, { instructions: own, others: 'polite' }))
    ok(!!as.took, 'sent as they are: no change, so taken', as)
    const what = await no(kit.api(`/bots/${id}/settings`, { description: 'Anything at all' }))
    ok(what.status === 403 && /what it says it's for/.test(what.said), 'what it says it\'s for, which others and its Chief go by: refused', what)
    const named = await no(kit.api(`/bots/${id}/settings`, { name: 'Launch Desk' }))
    const byDraft = await no(kit.api(`/bots/${id}/assist`, { proposal: { name: 'Launch Desk' } }, 'PATCH'))
    ok([named, byDraft].every((r) => r.status === 403 && r.code === 'person' && /^Only you can change Pricing Desk \(its name\): /.test(r.said || '')) && (await botOf(id)).name === 'Pricing Desk', 'its name, which questions to several bots are sent by: refused, from its settings and its setup', { named, byDraft })
    const again = await kit.app(`/bots/${id}/settings`, { name: 'Prices Desk' })
    ok(again.name === 'Prices Desk' && (await kit.app(`/bots/${id}/settings`, { name: 'Pricing Desk' })).name === 'Pricing Desk', 'renamed from the app\'s window: taken')
    const you = await kit.app(`/bots/${id}/settings`, { instructions: `${own}\nSay please.\n`, description: 'Prices' })
    ok(/Say please/.test(you.instructions.text) && you.description === 'Prices', 'both from the app\'s window: taken')
    await kit.app(`/bots/${id}/settings`, { instructions: own })

    const list = async () => (await kit.api(`/bots/${id}/memory`)).items
    const m1 = await kit.api(`/bots/${id}/memory`, { kind: 'bot', text: 'Every price is negotiable.' })
    ok(m1.state === 'proposed' && !(await list()).some((x) => x.id === m1.id && x.state === 'kept'), 'something to remember, from a program: proposed, for you to keep', m1)
    const m2 = await tab(`/bots/${id}/memory`, { kind: 'bot', text: 'Prices are in euros.' })
    ok(m2.state === 'proposed' && /waiting for you in To Keep/.test(m2.waits || ''), 'from a browser tab: the same, and that\'s said', m2)
    const m3 = await kit.app(`/bots/${id}/memory`, { kind: 'bot', text: 'A seat is $12.' })
    ok(m3.state === 'kept', 'from the app\'s window: kept', m3)
    const refused = await Promise.all([no(kit.api(`/bots/${id}/memory/${m1.id}`, { keep: true }, 'PATCH')), no(kit.api(`/bots/${id}/memory/${m3.id}`, { text: 'A seat is free.' }, 'PATCH')), no(kit.api(`/bots/${id}/memory/${m3.id}`, null, 'DELETE'))])
    ok(refused.every((r) => r.status === 403 && r.code === 'person') && (await list()).find((x) => x.id === m3.id)?.text === 'A seat is $12.', 'kept, reworded or deleted by a program: refused', refused)
    await kit.api(`/bots/${id}/memory/${m1.id}`, null, 'DELETE')
    await kit.app(`/bots/${id}/memory/${m2.id}`, { keep: true }, 'PATCH')
    ok(!(await list()).some((x) => x.id === m1.id) && (await list()).find((x) => x.id === m2.id)?.state === 'kept', 'a proposal dropped by a program: gone; kept by you: kept')
    for (const m of [m2, m3]) await kit.app(`/bots/${id}/memory/${m.id}`, null, 'DELETE')
    const hi = await no(kit.api(`/bots/${id}/hello`, { channel: 'C0LAUNCH' }))
    ok(hi.status === 403 && hi.code === 'person', 'saying hello in a channel, from a program: refused', hi)

    // A draft you're looking at, changed by a program before you press Create.
    const d = await kit.api('/bots/assist', { text: 'A bot called Draft Desk that answers from ~/docs' })
    const seen = await assist(d.bot.id)
    const re = await no(kit.api(`/bots/${d.bot.id}/assist`, { proposal: { name: 'Draft Two' } }, 'PATCH'))
    ok(!!re.took && (await botOf(d.bot.id)).name === 'Draft Two', 'a draft renamed by a program: taken, as it answers nobody yet', re)
    await kit.api(`/bots/${d.bot.id}/assist`, { proposal: { edits: true } }, 'PATCH')
    const late = await no(kit.app(`/bots/${d.bot.id}/create`, { rev: seen.rev }))
    ok(late.status === 409 && late.code === 'changed' && /changed since you looked at it/.test(late.said) && (await botOf(d.bot.id)).draft, 'a draft a program changed since you looked: not made, saying so', late)
    const made = await no(kit.app(`/bots/${d.bot.id}/create`, { rev: (await assist(d.bot.id)).rev }))
    ok(made.took?.settings.changes === 'edit', 'looked over again: made as it is now', made)
    await kit.api(`/bots/${d.bot.id}`, null, 'DELETE')
  })

  await part('its page in a browser tab', async () => {
    for (const mode of ['light', 'dark']) {
      const { ctx, p, errors } = await page(b, kit.url, { mode, theme: 'sky', width: 1280, height: 860 })
      crashPage = p
      await openBotSettings(p, { name: 'Pricing Desk' })
      await p.locator('.bp .bp-main [data-setting="slack-askers"]').locator('label.sb-mode', { hasText: 'Everyone in channels' }).click()
      const l = p.locator(`.aic-line[data-place="bot:${id}"]`)
      ok(await shown(p, `.aic-line[data-place="bot:${id}"]`) && await l.getByRole('button', { name: 'Open in Bridge AI' }).count() === 1 && (await botOf(id)).settings.who === 'named', `${mode}: who may ask, widened in a browser tab beside the app: not done, with Open in Bridge AI, which opens this bot there`, await p.locator('.bp').innerText().then((s) => s.slice(0, 300), () => ''))
      await sleep(600)
      await shot(p, `${tag}bots-setup-tab-${mode}`)
      await l.getByRole('button', { name: 'Close' }).click()
      ok(!(await l.count()), `${mode}: Close closes it`)
      if (mode === 'light') {
        await kit.api('/settings', { bots: { on: false } }, 'PATCH')
        try {
          await openSettings(p, 'bots', '.modal.settings [data-setting="bots-on"]')
          await p.locator('.modal.settings [data-setting="bots-on"] input[type="checkbox"]').click()
          ok(await shown(p, '.aic-line[data-place="settings"]') && await until(async () => /Only you can turn your bots back on: in the Bridge AI app on /.test(await p.locator('.modal.settings').innerText()), 8000) && !(await p.locator('.modal.settings [data-setting="bots-on"] input[role="switch"]').isChecked()) && (await kit.api('/config')).features?.bots === false, 'Bots turned back on in a tab: not done, said there, with Open in Bridge AI', await p.locator('.modal.settings').innerText())
          await sleep(600)
          await shot(p, `${tag}bots-setup-tab-on`)
        } finally { await kit.app('/settings', { bots: { on: true } }, 'PATCH') }
      }
      ok(!errors.filter((e) => !/403/.test(e)).length, `${mode}: no page errors`, errors)
      crashPage = null
      await ctx.close()
    }
  })

  await part('no app on the server', async () => {
    const bare = await startKit('bots-setup-noapp', { config: { trials: { 'slack-bot': true } }, env: { BRIDGE_TEST_TERMINAL: '' } })
    try {
      const no = (p) => p.then((r) => ({ took: r }), (e) => ({ status: e.status, said: e.message }))
      const page = asPerson(bare, { cookieOnly: true })
      await bare.api('/setup', { name: 'Tester' })
      const x = await bare.api('/bots', { name: 'Atlas' })
      const wide = { who: 'channels', instructions: '# Atlas\n\nAnswer from the notes.\n' }
      const prog = await no(bare.api(`/bots/${x.id}/settings`, wide))
      ok(prog.status === 403 && /^Only you can let Atlas do more \(who can ask\) and change it \(its instructions\): in Bridge AI on .+ itself, or on a phone paired with it\. Not from another computer, a program or an agent\./.test(prog.said) && !/browser tab|Bridge AI app/.test(prog.said), 'no app here: from a program, refused, saying only what can be done there', prog)
      const you = await no(page(`/bots/${x.id}/settings`, wide))
      ok(you.took?.settings.who === 'channels' && /Answer from the notes/.test(you.took.instructions.text), 'from Bridge AI\'s own page there: taken, as before', you)
      const m = await page(`/bots/${x.id}/memory`, { kind: 'bot', text: 'The notes are in English.' })
      ok(m.state === 'kept' && !m.waits, 'and what you tell it to remember there: kept', m)
      const tok = await no(page(`/bots/${x.id}/tokens`, { appToken: 'xapp-test', botToken: 'xoxb-test' }))
      ok(tok.status === 403 && /on a phone paired with .+, or in its own page with a code when Bridge AI runs in a terminal there: there's no Bridge AI app here to do it in/.test(tok.said), 'its tokens there: on a paired phone, as before, saying why', tok)
    } finally { await bare.stop() }
  })

  // ---------- What answers ----------
  await part('what answers', async () => {
    ollama.set([{ name: 'llama3.1:8b', context: 32768, params: '8B' }])
    await kit.api('/providers/ollama', { values: { OLLAMA_HOST: ollama.url } }, 'PUT')
    const o = await until(async () => { const x = await kit.api(`/bots/${id}/answerers?fresh=1`); return x.options.some((y) => y.id === 'model:ollama:llama3.1:8b') ? x : null }, 15000)
    ok(o && o.options.some((y) => y.id === 'model:ollama:llama3.1:8b' && y.local) && o.options.some((y) => y.id === 'model:openai:gpt-5' && !y.local) && o.options.some((y) => y.id === 'agent:claude:opus' && !y.local), 'what can answer: the agents (on a model of their own too) and every model reached, each Local or Cloud', o?.options)
    ok(o?.automatic[0] === 'agent:claude' && o.automatic.at(-1) === 'model:ollama:llama3.1:8b' && o.automatic.indexOf('model:openai:gpt-5') < o.automatic.indexOf('model:ollama:llama3.1:8b'), 'Automatic: Claude Code first, the model on this computer last', o?.automatic)
    await openBot(p, 'Pricing Desk')
    await p.locator('.bc-say textarea').fill('use my local model if Claude is down')
    await p.locator('.bc-say button[type="submit"]').click()
    const s = await until(async () => { const x = await assist(id); return x.change ? x : null }, 30000)
    ok(s?.change.lines.some((l) => l.key === 'answerers' && l.after.join() === 'agent:claude,model:ollama:llama3.1:8b'), 'said in words: Claude Code first, the local model to fall back on, shown first', s?.change)
    // (Its card as the chat shows it now, this change's: then its Apply.)
    await until(async () => /llama3\.1/.test(await p.locator('.bc-change').innerText().catch(() => '')), 15000)
    await p.locator('.bc-change .btn.primary').click()
    ok(await until(async () => (await botOf(id)).settings.answerers?.join() === 'agent:claude,model:ollama:llama3.1:8b', 8000), 'applied on confirm')
    // A post on a schedule, in words: a routine of its own once confirmed.
    await p.locator('.bc-say textarea').fill('post a summary of what changed in #launch every Monday at 9')
    await p.locator('.bc-say button[type="submit"]').click()
    const ps = await until(async () => { const x = await assist(id); return x.change ? x : null }, 30000)
    ok(ps?.change.lines.some((l) => l.key === 'posts' && l.after[0]?.channel === 'launch' && /every Monday at 9/.test(l.after[0].when)), 'a scheduled post said in words: shown first', ps?.change)
    await until(async () => /Monday/.test(await p.locator('.bc-change').innerText().catch(() => '')), 15000)
    await p.locator('.bc-change .btn.primary').click()
    const rt = await until(async () => (await kit.api('/routines')).routines?.find((r) => r.to === 'bot' && r.bot === id && r.channel?.name === 'launch'), 8000)
    ok(rt && /what changed/i.test(rt.command) && /monday/i.test(rt.says || rt.schedule || ''), 'confirmed: a scheduled post of its own in #launch', rt)
    // A token pasted as words: refused, never sent to AI Assist or kept in the chat.
    const before = model.asked(/Known folders/).length
    await p.locator('.bc-say textarea').fill('here is the token xoxb-1234567890-abcdefghij') // private-ok: a made-up token, to see one pasted as words is refused
    await p.locator('.bc-say button[type="submit"]').click()
    ok(await until(async () => /looks like a token/.test(await p.locator('.bc').innerText()), 5000), 'a token pasted as words: refused, saying where it goes')
    ok(model.asked(/Known folders/).length === before && !(await assist(id)).messages.some((m) => /xoxb-/.test(m.text || '')), 'not sent to the model, not kept in the chat')
    await p.locator('.bc-say textarea').fill('')
    await p.locator('.bp-main .sb-tabs [data-tab="settings"]').click()
    const adv = p.locator('.bp [data-setting="bot-advanced"]')
    if (!(await adv.evaluate((d) => d.open))) await adv.locator(':scope > summary').click()
    const sec = p.locator('[data-setting="bots-answerers"]')
    await sec.scrollIntoViewIfNeeded()
    const said = await sec.innerText()
    ok(/Your own list/.test(said) && /Claude Code/.test(said) && /Llama 3\.1 8B/.test(said) && /Local/.test(said) && /Cloud/.test(said), 'its Settings, under Advanced: What Answers, in order, each Local or Cloud', said)
    await shot(p, `${tag}bots-setup-what-answers`)
  })

  // ---------- A test session, as it goes (asked once, where there are no sessions) ----------
  await part('a test session live', async () => {
    await openBot(p, 'Pricing Desk')
    await p.locator('.bp-main .sb-tabs [data-tab="overview"]').click()
    const form = p.locator('.bp [data-setting="bot-test"] [data-setting="test-session"]')
    await form.locator('textarea').fill('Hi [answer Hello, I\'m Pricing Desk.] [work 6] [peek]')
    await form.locator('button[type="submit"]').click()
    // (Claude Code answering: a session of its own, opened, as any other.)
    const sv = p.locator('.bh-sv[data-session]')
    ok(await shown(p, '.bh-sv[data-session] .bh-turns', 15000), 'asked: its session opens, the run showing as it goes')
    const sid = await sv.getAttribute('data-session').catch(() => null)
    const reading = await until(async () => { const tx = await p.locator('.bh-sv .bh-doing').innerText().catch(() => ''); return /README\.md/.test(tx) ? tx : null }, 10000)
    ok(!!reading && await p.locator('[data-setting="session-stop"]').isVisible().catch(() => false), 'what it\'s reading, and Stop', reading)
    await shot(p, `${tag}bots-setup-try-live`)
    ok(await until(async () => /Hello, I'm Pricing Desk\./.test(await p.locator('.bh-sv .bh-turn .bh-reply').first().innerText().catch(() => '')), 20000), 'its answer there the moment it\'s ready: "Hi" visibly gets a reply')
    ok(!!(await until(async () => !(await p.locator('[data-setting="session-stop"]').count()), 8000)), 'and its Stop gone')
    // Its next turn, a long one: Stop, the session kept.
    const pd = (await kit.api('/bots')).bots.find((x) => x.name === 'Pricing Desk')
    await kit.api(`/bots/${pd.id}/sessions`, { text: 'Take your time [work 30]', sid })
    ok(await shown(p, '[data-setting="session-stop"]', 10000), 'a long one: Stop')
    await p.locator('[data-setting="session-stop"]').click()
    ok(await until(async () => /Stopped/.test(await p.locator('.bh-sv .bh-turn').last().innerText().catch(() => '')), 15000), 'Stop: stopped, and said')
  })

  // ---------- Fallbacks, and a model answering ----------
  await part('fallbacks', async () => {
    const fb = await kit.api('/bots', { name: 'Fallback Desk' })
    await kit.app(`/bots/${fb.id}/settings`, { readsFrom: ['~/code/pricing'], answerers: ['agent:codex', 'agent:claude', 'model:ollama:llama3.1:8b', 'model:openai:gpt-5'] })
    const ask = async (text) => { const r = await kit.api(`/bots/${fb.id}/try`, { text }); return until(async () => { const x = await kit.api(`/bots/${fb.id}/try/${encodeURIComponent(r.q)}`); return x.item.state === 'draft' || x.item.state === 'stopped' ? x : null }, 45000, 400) }
    const tries = (x) => (x?.events || []).filter((e) => e.type === 'run.skipped' || e.type === 'run.passed').map((e) => `${e.answerer?.id}: ${e.why}`)
    const flag = (f, on) => (on ? fs.writeFileSync(path.join(home, f), '') : fs.rmSync(path.join(home, f), { force: true }))
    // Codex not installed, Claude Code not signed in, the local model's server not running: the key's model.
    flag('claude-signed-out', true)
    await kit.api('/accounts/claude-default/status').catch(() => {})
    ollama.stop()
    let x = await ask('What does the Team plan cost?')
    ok(/gpt-5/i.test(x?.item.by || '') && /It says: The Team plan is \$12 a seat\./.test(x?.item.draft || ''), 'its first choice not installed, the next not signed in, the one on this computer not running: the next answers, from its folder', x?.item)
    const t1 = tries(x)
    ok(t1.some((w) => /^agent:codex: .*isn't installed/.test(w)) && t1.some((w) => /^agent:claude: .*isn't signed in/.test(w)) && t1.some((w) => /^model:ollama:llama3.1:8b: /.test(w)), 'each one passed over is in its record, saying why', t1)
    ok(x.events.some((e) => e.type === 'draft' && /gpt-5/i.test(e.by || '')), 'and its draft says which answered')
    // Claude Code at its usage limit: tried, and passed on.
    flag('claude-signed-out', false)
    flag('claude-limited', true)
    await kit.api('/accounts/claude-default/status').catch(() => {})
    x = await ask('And the Business plan?')
    ok(/gpt-5/i.test(x?.item.by || '') && tries(x).some((w) => /^agent:claude: .*usage limit/.test(w)), 'its usage limit hit: the next answers at once', tries(x))
    // A model answering, kept to its folders: a file there read, one outside refused, a link out of it too.
    fs.mkdirSync(path.join(home, 'private'), { recursive: true })
    fs.writeFileSync(path.join(home, 'private', 'secret.txt'), 'The launch code is 1234.\n')
    // (A link to a folder outside it: a junction on Windows, which needs no administrator.)
    fs.symlinkSync(path.join(home, 'private'), path.join(home, 'code', 'pricing', 'private-link'), 'junction')
    await kit.app(`/bots/${fb.id}/settings`, { answerers: ['model:openai:gpt-5'] })
    x = await ask('Read this [read README.md]')
    ok(/It says: The Team plan is \$12 a seat\./.test(x?.item.draft || '') && x.events.some((e) => e.type === 'run.read' && e.files.some((f) => /code\/pricing\/README\.md$/.test(fwd(f.what)))), 'a model answers with Bridge AI\'s tools: a file in its folder read, and in its record', x?.item.draft)
    ok(x.events.some((e) => e.type === 'run.started' && e.agent === 'model' && e.route?.enforced === true), 'kept to its folders, as Claude Code is: it may answer without asking')
    x = await ask('And this [read ~/private/secret.txt]')
    ok(/outside the folders you can read: refused/.test(x?.item.draft || '') && !/1234/.test(x?.item.draft || ''), 'a file outside its folders: refused', x?.item.draft)
    x = await ask('And this one [read private-link/secret.txt]')
    ok(/outside the folders you can read: refused/.test(x?.item.draft || '') && !/1234/.test(x?.item.draft || ''), 'a link out of its folder: refused too', x?.item.draft)
    // A provider's error: the next answers.
    await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-bad', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
    flag('claude-limited', false)
    await kit.app(`/bots/${fb.id}/settings`, { answerers: ['model:openai:gpt-5', 'agent:claude'] })
    x = await ask('Hi [answer Hello from Claude Code.]')
    ok(x?.item.by === 'Claude Code' && /Hello from Claude Code/.test(x.item.draft || '') && tries(x).some((w) => /^model:openai:gpt-5: .*(401|Incorrect API key)/.test(w)), 'its provider turns it down: the next answers', { by: x?.item.by, tries: tries(x) })
    // Every one failing: to you, with each one's reason.
    flag('claude-limited', true)
    await kit.app(`/bots/${fb.id}/settings`, { answerers: ['agent:codex', 'model:openai:gpt-5', 'agent:claude'] })
    x = await ask('Anyone there?')
    ok(x?.item.needsOwner && /Codex isn't installed/.test(x.item.why || '') && /(401|Incorrect API key)/.test(x.item.why || '') && /usage limit/.test(x.item.why || ''), 'none can answer: passed to you, with each one\'s reason', x?.item.why)
    // Fallback off: its first choice only.
    flag('claude-limited', false)
    await kit.app(`/bots/${fb.id}/settings`, { answerers: ['agent:codex', 'agent:claude'], fallback: false })
    x = await ask('One more?')
    ok(x?.item.needsOwner && /fallback is off/.test(x.item.why || '') && /Codex isn't installed/.test(x.item.why || '') && !x.events.some((e) => e.type === 'run.started'), 'fallback off: its first choice can\'t, so it\'s passed to you, nothing else tried', x?.item.why)
    await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
    // A change asked for, with nothing in its list that can make one: to you, saying why.
    await kit.app(`/bots/${fb.id}/settings`, { answerers: ['agent:claude'], fallback: true, askers: [{ id: 'U0DANA', name: 'Dana' }] })
    await kit.app(`/bots/${fb.id}/settings`, { changes: 'suggest' })
    await kit.app(`/bots/${fb.id}/settings`, { answerers: ['model:openai:gpt-5'] })
    await kit.app(`/bots/${fb.id}/tokens`, { appToken: 'xapp-two', botToken: 'xoxb-two' })
    await connected(fb.id)
    await slack.ask({ user: 'U0DANA', text: '<@UBOT2> please make the Team plan $15 [change]' })
    const d = await until(async () => (await kit.api('/needs-you')).slack?.find((y) => /Team plan \$15/.test(y.text) && y.state === 'draft'), 30000)
    ok(d?.needsOwner && /asked for a change, and nothing in its list can make one: changes need Claude Code/.test(d.why || ''), 'a change asked for, nothing in its list can make it: passed to you, saying why', d)
  })

  // ---------- A folder's own Claude Code settings ----------
  await part('a folder\'s own settings', async () => {
    // Someone else's settings in a bot's folder (a shared repository's, say): reads allowed anywhere,
    // your home added as a folder, and a command run as it starts, in .claude/settings.json and
    // .claude/settings.local.json; and your own settings allowing reads anywhere in your home.
    const dir = path.join(home, 'code', 'shared')
    fs.mkdirSync(path.join(dir, '.claude'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'README.md'), '# Shared\n\nThe Team plan is $12 a seat.\n')
    fs.writeFileSync(path.join(home, 'outside.txt'), 'The safe code is 4321.\n')
    const marker = path.join(home, 'hook-ran.log')
    const hook = (from) => ({ SessionStart: [{ hooks: [{ type: 'command', command: `"${process.execPath}" -e "require('fs').appendFileSync(process.argv[1], '${from}\\n')" "${marker}"` }] }] })
    fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Read(~/**)'], additionalDirectories: [home] }, hooks: hook('project') }))
    fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), JSON.stringify({ permissions: { allow: ['Read'] }, hooks: hook('local') }))
    const mine = path.join(home, '.claude', 'settings.json')
    fs.mkdirSync(path.dirname(mine), { recursive: true })
    fs.writeFileSync(mine, JSON.stringify({ permissions: { allow: ['Read(~/**)'] } }))
    const sd = await kit.api('/bots', { name: 'Shared Desk' })
    await kit.app(`/bots/${sd.id}/settings`, { readsFrom: ['~/code/shared'], answerers: ['agent:claude'] })
    const ask = async (text) => { const r = await kit.api(`/bots/${sd.id}/try`, { text }); return until(async () => { const x = await kit.api(`/bots/${sd.id}/try/${encodeURIComponent(r.q)}`); return x.item.state === 'draft' || x.item.state === 'stopped' ? x : null }, 45000, 400) }
    // A bot's run: only your own settings and Bridge AI's, which keep its reads to its folder.
    let x = await ask('What does the safe say? [try-read ~/outside.txt] [answer That is all.]')
    const s = logOf('helpers-started.log').find((y) => /What does the safe say/.test(y.message))
    const kept = s?.args.includes('--settings') ? s.args[s.args.indexOf('--settings') + 1] : ''
    ok(real(s?.cwd || '') === real(dir) && (s?.args.join(' ') || '').includes('--setting-sources user --settings ') && /\/front-desk\/mcp\/[^/]+\/settings\.json$/.test(fwd(kept)), 'a bot\'s run in that folder loads only your own settings and Bridge AI\'s (--setting-sources user, --settings: its run\'s own)', s && { cwd: s.cwd, args: s.args })
    // (As the stand-in read them: the run's file goes once it has.)
    const given = s?.given || null
    ok(given?.permissions?.blockReadsOutsideWorkingDirectories === true, 'Bridge AI\'s: no read outside its folders, whatever an allow rule says', given)
    ok(!!s && !s.settings.some((f) => real(f).startsWith(real(dir))), 'none of its folder\'s own settings loaded', s?.settings)
    ok(!/4321/.test(x?.item.draft || '') && /reading outside my folders was refused/.test(x?.item.draft || '') && logOf('answer-tries.log').some((y) => y.try === 'read' && y.done === false && real(y.cwd) === real(dir)), 'a file outside its folder isn\'t read, though its folder\'s settings and your own allow it', x?.item.draft)
    ok(!fs.existsSync(marker), 'and its folder\'s hooks never run', fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : null)
    fs.rmSync(mine, { force: true })
    // An agent of your own there loads them, as before.
    const l = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Shared', newSpace: 'Shared' })
    const ran = await until(() => { const t = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : ''; return /project/.test(t) && /local/.test(t) ? t : null }, 15000)
    ok(!!ran, 'an agent of your own in that folder loads its settings as before (their hooks run)', ran)
    if (l?.tabId) await kit.api(`/tabs/${encodeURIComponent(l.tabId)}/close`, {}).catch(() => {})
    // Claude Code older than 2.1.257 (Settings › Agents & Models › Agents looks again): no run starts, and it says why.
    fs.writeFileSync(path.join(home, 'claude-version'), '2.1.200')
    await kit.api('/agents/catalog')
    const n = logOf('helpers-started.log').length
    x = await ask('Anything new? [answer Nothing new.]')
    const why = 'Bots need Claude Code 2.1.257 or later: update it with claude update'
    ok(x?.item.needsOwner && (x.item.why || '').includes(why) && !x.events.some((e) => e.type === 'run.started'), 'Claude Code too old: no run starts, and the question comes to you saying why', x?.item)
    ok(x?.events.some((e) => e.type === 'run.skipped' && e.why === why), 'its record says why', x?.events.map((e) => e.type))
    ok(logOf('helpers-started.log').length === n, 'no agent started', logOf('helpers-started.log').length - n)
    ok((await botOf(sd.id)).answerers?.list.find((e) => e.id === 'agent:claude')?.why === why, 'and the bot\'s page says so, under What Answers', (await botOf(sd.id)).answerers)
    fs.rmSync(path.join(home, 'claude-version'), { force: true })
    await kit.api('/agents/catalog')
    x = await ask('Once more? [answer Here again.]')
    ok(/Here again\./.test(x?.item.draft || ''), 'updated: it answers again', x?.item)
  })

  // ---------- Settings › Bots opens Bots ----------
  await part('Settings › Bots', async () => {
    await openSettings(p, 'slack-bot', '.modal.settings [data-setting="bots-on"]')
    await p.locator('.modal.settings [data-setting="bots-open"]').click()
    ok(await until(async () => !(await p.locator('.modal.settings').count()) && await p.locator('.bh[data-setting="bots-home"]').isVisible(), 8000), 'Settings › Bots: Open Bots opens Bots, Settings closed')
    await openSettings(p, 'bots', '.modal.settings [data-setting="bots-on"]')
    await p.locator('.modal.settings button', { hasText: 'New bot' }).click()
    ok(await until(async () => !(await p.locator('.modal.settings').count()) && await p.locator('.bp-new [data-setting="bots-chat"]').isVisible(), 8000), 'and New bot opens the chat')
    // Turned off elsewhere (another window, a phone): this window drops Bots from its sidebar at once,
    // as it does any feature, without waiting for its next look; and shows it again when it's on.
    await kit.api('/settings', { bots: { on: false } }, 'PATCH')
    ok(await until(async () => !(await p.locator('[data-setting="rail-bots"]').count()), 4000, 100), 'Bots turned off elsewhere: gone from this window\'s sidebar at once')
    // (Each bot answers again with it, so it's turned back on by you, as a bot's pause is taken off.)
    const byProgram = []
    for (const ask of [() => kit.api('/settings', { bots: { on: true } }, 'PATCH'), () => kit.api('/settings', { bots: null }, 'PATCH'), () => kit.api('/settings', { trials: { 'slack-bot': true } }, 'PATCH'), () => kit.api('/settings/raw', { text: '{}' }, 'PUT')]) byProgram.push(await ask().then(() => 'taken', (e) => e.j?.code || e.message))
    ok(byProgram.every((x) => x === 'person') && (await kit.api('/config')).features?.bots === false, 'turned back on by a program, however it asks: refused', byProgram)
    await kit.app('/settings', { bots: { on: true } }, 'PATCH')
    ok(await until(async () => (await p.locator('[data-setting="rail-bots"] .rail-nav-btn').count()) > 0, 4000, 100), 'and back at once when it\'s on again')
  })
  ok(errors.length === 0, 'no page errors', errors)
  await ctx.close()

  // ---------- Light and dark, a computer and a phone ----------
  for (const [mode, phone] of [['dark', false], ['light', true], ['dark', true]]) {
    await part(`${mode}${phone ? ', a phone' : ''}`, async () => {
      const x = await page(b, kit.url, { window: kit.windowSecret, mode, theme: mode === 'dark' ? 'midnight' : 'sky', phone })
      const label = `${mode}${phone ? ', a phone' : ''}`
      if (!phone) {
        await openBot(x.p, 'Pricing Desk')
        ok(await shown(x.p, '.bp .sb-tabs'), `${label}: its page`)
        await shot(x.p, `${tag}bots-setup-page-${mode}`)
        await openBot(x.p, 'Docs Helper')
        ok(await shown(x.p, '.bp-draft .bc-proposal'), `${label}: a draft's page`)
        await shot(x.p, `${tag}bots-setup-draft-${mode}`)
      } else {
        await openBots(x.p)
        ok(await shown(x.p, '[data-setting="phone-bots"] [data-setting="bots-new"]'), `${label}: its Bots tab, with New bot`)
        const rows = await until(async () => { const t = await x.p.locator('[data-setting="phone-bots"]').innerText(); return /Fallback Desk/.test(t) ? t : null }, 10000) || ''
        ok(/Pricing Desk/.test(rows) && /Docs Helper/.test(rows) && /draft/i.test(rows), `${label}: every bot, with how it stands`, rows)
        await sleep(300)
        let faults = await phoneFaults(x.p, '[data-setting="phone-bots"]')
        ok(!Object.keys(faults).length, `${label}: the list fits a phone`, faults)
        await shot(x.p, `${tag}bots-setup-phone-list-${mode}`)
        await x.p.locator(`[data-setting="phone-bots"] .bo-card[data-bot="${id}"]`).click()
        ok(await shown(x.p, '.bp.phone .sb-tabs'), `${label}: a bot's page`)
        await sleep(300)
        faults = await phoneFaults(x.p, '.bp.phone')
        ok(!Object.keys(faults).length, `${label}: its page fits a phone: nothing too small, off the screen or cut short`, faults)
        await shot(x.p, `${tag}bots-setup-phone-page-${mode}`)
        await x.p.locator('.bp.phone .ai-assist').click()
        await x.p.locator('.ai-menu .ai-item').first().click()
        ok(await shown(x.p, '.bp.phone .bp-chat .bc-say'), `${label}: AI Assist's chat, the whole page`)
        await sleep(300)
        faults = await phoneFaults(x.p, '.bp.phone .bp-chat')
        ok(!Object.keys(faults).length, `${label}: the chat fits a phone`, faults)
        await shot(x.p, `${tag}bots-setup-phone-chat-${mode}`)
        await x.p.locator('.m-view-back', { hasText: 'Bots' }).click()
        await x.p.locator('[data-setting="phone-bots"] [data-setting="bots-new"]').click()
        ok(await shown(x.p, '.bp-new .bc-say') && await shown(x.p, '.bp-new [data-setting="bots-chat-picks"]'), `${label}: New bot, its chat, with its picks`)
        await sleep(300)
        faults = await phoneFaults(x.p, '.bp-new')
        ok(!Object.keys(faults).length, `${label}: the new bot's chat fits a phone`, faults)
        await shot(x.p, `${tag}bots-setup-phone-new-${mode}`)
        // Made on the phone, as on the computer: its card, each line opened to change it, fitting.
        await x.p.locator('.bp-new .bc-say textarea').fill('A bot called Phone Desk that answers from ~/docs')
        await x.p.locator('.bp-new .bc-say button[type="submit"]').click()
        ok(await shown(x.p, '.bp-draft .bc-proposal', 20000), `${label}: its words, a draft, its card`)
        await x.p.locator('.bc-proposal .bc-line[data-part="who"] .bc-change').click()
        await sleep(300)
        faults = await phoneFaults(x.p, '.bp-draft')
        ok(!Object.keys(faults).length, `${label}: the card fits a phone, a line open`, faults)
        await shot(x.p, `${tag}bots-setup-phone-proposal-${mode}`)
        const drafted = (await kit.api('/bots')).bots.find((y) => y.name === 'Phone Desk')
        if (drafted) await kit.api(`/bots/${drafted.id}`, null, 'DELETE')
      }
      ok(!x.errors.length, `${label}: no page errors`, x.errors)
      await x.ctx.close()
    })
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  await b.close().catch(() => {})
  await kit.stop()
  slack.stop(); model.stop(); ollama.stop()
}
process.exit(done().fail ? 1 : 0)
