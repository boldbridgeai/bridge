// Auto in Bridge AI's own chat (Any model: server/chatagent.js, shared/router.js autoOrder and
// autoWhy), with a stand-in Claude Code signed in (its one-shot mode answers, or says it's at its
// weekly limit, "resets 4am"), the stand-in model as OpenAI behind a door that can answer 429 or
// drop the connection, and a stand-in Ollama on this computer. Checked:
//   the order Auto tries models in: your Default Model Flow's first, then a sign-in (Claude's
//   first), a key's usual model, a cloud's, a key's other models, and a model on this computer
//   last; in a folder no sign-in (no tools); and why it went past one (a limit and when it resets,
//   no connection, anything else);
//   the menus: Auto the first entry in Any model's list (Home, the new agent dialog, a chat's model
//   button), saying what it starts with and falls back on, and the default for a new chat as it was;
//   a chat on Auto answered by Claude and labelled so; Claude at its limit: the next with room
//   answers at once, saying "Claude's limit is reached until 4am", and Claude isn't asked again for
//   a while; every model elsewhere at its limit: the model on this computer answers, saying so;
//   picked again, Auto starts from Claude again;
//   in a folder with no connection: straight to the model on this computer, saying it couldn't
//   reach the other; with no connection and no model here: the chat says so and what to do;
//   no model at all: the chat says so and what to do, never nothing;
//   the labels under each reply and Auto's menu in the app, on a computer and a phone, light and dark.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { startKit, startModel, startLocalModel, checks, until, freePort, browser, page, shot, phoneFaults, TEST, OUT } from '../lib/harness.mjs'

const { ok, done } = checks('chat-auto')
const router = await import('../../shared/router.js')

// ---------- The rules, on their own ----------
{
  const list = [
    { id: 'bridge:gemma-4-e4b', label: 'Gemma 4 E4B', via: 'local', builtin: true },
    { id: 'cli:codex', label: 'ChatGPT', via: 'sign-in' },
    { id: 'cli:claude', label: 'Claude', via: 'sign-in' },
    { id: 'anthropic:claude-sonnet-5-5', label: 'Claude Sonnet 5.5', via: 'key', more: true },
    { id: 'anthropic:claude-opus-5-5', label: 'Claude Opus 5.5', via: 'key' },
    { id: 'openai:gpt-6.2-sol', label: 'GPT-6.2 Sol', via: 'key' },
    { id: 'ollama:gemma3:4b', label: 'gemma3:4b', via: 'local' },
    { id: 'azure:prod', label: 'prod', via: 'cloud' },
  ]
  const ids = (o) => router.autoOrder(list, o).map((m) => m.id).join(' ')
  ok(ids() === 'cli:claude cli:codex anthropic:claude-opus-5-5 openai:gpt-6.2-sol azure:prod anthropic:claude-sonnet-5-5 ollama:gemma3:4b bridge:gemma-4-e4b',
    'Auto\'s order: Claude\'s sign-in, other sign-ins, each key\'s usual model, a cloud\'s, a key\'s other models, then the models on this computer', ids())
  ok(ids({ project: true, locals: ['bridge:gemma-4-e4b'] }) === 'anthropic:claude-opus-5-5 openai:gpt-6.2-sol azure:prod anthropic:claude-sonnet-5-5 bridge:gemma-4-e4b ollama:gemma3:4b',
    'in a folder: no sign-in (its one-shot mode has no tools), and the local model built in first among those on this computer when it\'s the one in use', ids({ project: true, locals: ['bridge:gemma-4-e4b'] }))
  ok(ids({ chain: ['openai:gpt-6.2-sol', 'groq:gone', 'ollama:gemma3:4b'] }).startsWith('openai:gpt-6.2-sol ollama:gemma3:4b cli:claude '),
    'your Default Model Flow first, in its order, only the models you reach now', ids({ chain: ['openai:gpt-6.2-sol', 'groq:gone', 'ollama:gemma3:4b'] }))
  ok(router.autoOrder([], {}).length === 0 && router.autoOrder([{ id: 'cli:claude', via: 'sign-in' }], { project: true }).length === 0, 'nothing to try: an empty order (in a folder, a sign-in alone doesn\'t count)')
  const limit = router.autoWhy(Object.assign(new Error('Claude Code is at its usage limit: You\'ve hit your weekly limit · resets 4am (America/Los_Angeles)'), { code: 'limit', said: 'You\'ve hit your weekly limit · resets 4am (America/Los_Angeles)' }))
  const rate = router.autoWhy(Object.assign(new Error('OpenAI says you\'re over your limit for now (Rate limit reached). Try again later, or pick another model.'), { status: 429 }))
  const off = router.autoWhy(Object.assign(new Error('Couldn\'t reach OpenAI. Check this computer\'s connection.'), { code: 'unreachable' }))
  const dns = router.autoWhy(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }))
  const other = router.autoWhy(new Error('OpenAI refused the key. Check it, or paste a new one.'))
  ok(limit.kind === 'limit' && limit.resets === '4am' && rate.kind === 'limit' && !rate.resets && off.kind === 'offline' && dns.kind === 'offline' && other.kind === 'error',
    'why Auto went past one: a limit and when it resets, no connection, anything else', { limit, rate, off, dns, other })
}

// ---------- A computer with Claude signed in, OpenAI's key and Ollama ----------
const model = await startModel('chat-auto')
const door = { mode: 'ok' } // ok | limit | down
const proxy = http.createServer((req, res) => {
  if (req.method === 'POST' && door.mode === 'down') return req.socket.destroy()
  if (req.method === 'POST' && door.mode === 'limit') { res.writeHead(429, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'Rate limit reached for requests', type: 'requests' } })) }
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const up = http.request(`${model.url}${req.url}`, { method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res) })
    up.on('error', () => req.socket.destroy())
    up.end(Buffer.concat(chunks))
  })
})
const proxyPort = await freePort()
await new Promise((r) => proxy.listen(proxyPort, '127.0.0.1', r))
const ollama = await startLocalModel('chat-auto', 'ollama', [{ name: 'gemma3:4b', context: 32768, loaded: 32768, thinks: false, params: '4B' }])
const kit = await startKit('chat-auto', {
  env: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `http://127.0.0.1:${proxyPort}/v1`, OLLAMA_HOST: ollama.url, LM_STUDIO_BASE_URL: 'http://127.0.0.1:9/v1' },
})
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const usual = path.join(kit.home, '.claude')
const atLimit = (on) => { fs.mkdirSync(usual, { recursive: true }); const f = path.join(usual, 'stand-in-limit'); if (on) fs.writeFileSync(f, ''); else fs.rmSync(f, { force: true }) }
const printed = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-print.log'), 'utf8').split('\n').filter(Boolean).length } catch { return 0 } }
const said = async (paneId) => ((await kit.api(`/agents/${encodeURIComponent(paneId)}/transcript`).catch(() => null))?.messages || []).filter((m) => m.role === 'assistant')
// Sent, and its answer back: the newest answer once there's one more than before.
const ask = async (paneId, text) => {
  const before = (await said(paneId)).length
  await until(async () => (await kit.api('/fleet')).agents?.find((a) => a.paneId === paneId)?.status !== 'working', 20000, 300)
  await kit.api(`/agents/${encodeURIComponent(paneId)}/prompt`, { text })
  return until(async () => { const a = await said(paneId); return a.length > before && a.at(-1) }, 30000, 300)
}

let b = null
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  fs.mkdirSync(usual, { recursive: true })
  fs.writeFileSync(path.join(usual, '.credentials.json'), '{}')
  await kit.api('/subscriptions?refresh=1')
  const cm = await kit.api('/chat/models?refresh=1')
  const gpt = cm.models.find((m) => m.id.startsWith('openai:') && !m.more)
  ok(cm.models.some((m) => m.id === 'cli:claude') && !!gpt && cm.models.some((m) => m.id === 'ollama:gemma3:4b'), 'the models reached: Claude\'s sign-in, OpenAI\'s key and Ollama here', cm.models.map((m) => m.id))
  ok(cm.auto?.chat?.first?.id === 'cli:claude' && cm.auto?.chat?.local?.id === 'ollama:gemma3:4b' && cm.auto?.project?.first?.id === gpt?.id && cm.auto?.project?.local?.id === 'ollama:gemma3:4b',
    'Auto as it would go: Claude first and Ollama\'s model last in a chat; in a folder OpenAI\'s first (a sign-in has no tools)', cm.auto)

  // A chat on Auto: your smartest, Claude, answers and the reply says so.
  const chat = await kit.api('/chats', { kind: 'chat', model: 'auto', prompt: 'Hello Auto' })
  const first = await until(async () => (await said(chat.paneId)).at(-1), 30000, 300)
  ok(first && first.by?.name === 'Claude' && !first.by.local && first.auto && !first.instead && /stand-in's notes/.test(first.text), 'a chat on Auto: Claude answers, labelled Claude', first)
  const view = await kit.api(`/agents/${encodeURIComponent(chat.paneId)}/model`)
  ok(view.checked === 'auto' && view.current === 'auto' && view.labels?.auto === 'Auto' && view.auto?.first?.id === 'cli:claude' && view.auto?.local?.id === 'ollama:gemma3:4b', 'its model button: on Auto, with what Auto starts with and falls back on', { checked: view.checked, current: view.current, auto: view.auto })

  // Claude at its weekly limit: OpenAI answers at once, saying why.
  atLimit(true)
  let runs = printed()
  const second = await ask(chat.paneId, 'Second question')
  ok(second.by?.name === gpt.label && !second.by.local && second.instead?.name === 'Claude' && second.instead.kind === 'limit' && second.instead.resets === '4am' && /echo: Second question/.test(second.text),
    'Claude at its limit: the next with room (OpenAI\'s) answers at once, saying Claude\'s limit is reached until 4am', second)
  ok(printed() === runs + 1, 'Claude was asked once, and turned it down at its limit', { before: runs, after: printed() })
  // OpenAI at its limit too: the model on this computer answers.
  door.mode = 'limit'
  runs = printed()
  const third = await ask(chat.paneId, 'Third question')
  ok(third.by?.name === 'gemma3:4b' && third.by.local && third.instead?.name === 'Claude' && third.instead.kind === 'limit' && /local answer from gemma3:4b/.test(third.text),
    'every model elsewhere at its limit: gemma3:4b on this computer answers, saying Claude\'s limit is reached', third)
  ok(printed() === runs, 'and Claude, still at its limit, isn\'t asked again for a while', { before: runs, after: printed() })
  const lastAsked = ollama.sent().at(-1)
  ok(!!lastAsked && JSON.stringify(lastAsked).includes('Third question'), 'the model on this computer had the conversation', lastAsked)

  // Picked again: Auto starts from Claude, now back.
  atLimit(false)
  door.mode = 'ok'
  await kit.api(`/agents/${encodeURIComponent(chat.paneId)}/model`, { model: 'auto' })
  await until(async () => (await kit.api(`/agents/${encodeURIComponent(chat.paneId)}/model`)).switching?.state === 'done', 15000, 300)
  const back = await ask(chat.paneId, 'Fourth question')
  ok(back.by?.name === 'Claude' && !back.instead, 'Auto picked again: Claude answers again', back)

  // A chat in a folder, with no connection: straight to the model on this computer.
  const dir = path.join(kit.home, 'shop')
  fs.mkdirSync(dir, { recursive: true })
  door.mode = 'down'
  const work = await kit.api('/agents/launch', { kind: 'chat', model: 'auto', cwd: dir, prompt: 'Look at the shop' })
  const offline = await until(async () => (await said(work.paneId)).at(-1), 30000, 300)
  ok(offline && offline.by?.name === 'gemma3:4b' && offline.by.local && offline.instead?.name === gpt.label && offline.instead.kind === 'offline',
    'in a folder, with no connection: gemma3:4b on this computer answers, saying OpenAI\'s couldn\'t be reached', offline)

  // No connection and no model on this computer: said, with what to do.
  ollama.set([])
  const stranded = await kit.api('/agents/launch', { kind: 'chat', model: 'auto', cwd: dir, prompt: 'Anyone there?' })
  const none = await until(async () => (await said(stranded.paneId)).at(-1), 30000, 300)
  ok(none?.failed && /Auto couldn't get an answer from any of your models/.test(none.text) && none.text.includes(`${gpt.label}: couldn't be reached`) && /Check this computer's connection/.test(none.text) && !none.by,
    'no connection and no model here: the chat says so, naming what it tried, and what to do', none)
  ollama.set([{ name: 'gemma3:4b', context: 32768, loaded: 32768, thinks: false, params: '4B' }])
  door.mode = 'ok'

  // ---------- The app ----------
  const { b: br, which } = await browser()
  b = br
  const tag = which === 'webkit' ? 'webkit-' : ''
  const shots = (name) => path.join(OUT, 'shots', `${tag}chat-auto-${name}.png`)
  for (const [mode, phone] of [['light', false], ['dark', false], ['light', true], ['dark', true]]) {
    const at = `${phone ? 'phone' : 'computer'}, ${mode}`
    const { ctx, p, errors } = await page(b, kit.url, { mode, theme: mode === 'dark' ? 'midnight' : 'sky', phone })
    await p.waitForSelector(phone ? '.tabbar button' : '.app', { timeout: 20000 })
    // (Opened once the app is listening: asked again until its Chat shows.)
    await until(async () => {
      await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), chat.paneId)
      return p.locator('.msg-by').first().waitFor({ timeout: 2000 }).then(() => true, () => false)
    }, 20000, 200)
    const labels = await until(async () => { const l = await p.locator('.msg-by').allInnerTexts(); return l.length >= 4 && l }, 15000, 300)
    ok(labels && labels[0] === 'Claude' && labels[1] === `Answered by ${gpt.label}: Claude's limit is reached until 4am` && labels[2] === 'Answered by gemma3:4b, on this computer: Claude\'s limit is reached until 4am' && labels[3] === 'Claude',
      `${at}: under each reply, the model that gave it; when Auto went past Claude, which answered and why`, labels)
    const shown = await p.evaluate(() => [...document.querySelectorAll('.msg-by')].every((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && +getComputedStyle(e).opacity > 0 && r.right <= innerWidth + 1 }))
    ok(shown, `${at}: the labels show without hovering, inside the screen`)
    await p.locator('.msg-by.instead').last().scrollIntoViewIfNeeded()
    await p.screenshot({ path: shots(`${phone ? 'phone' : 'computer'}-${mode}-chat`) })
    if (phone) {
      const f = await phoneFaults(p, '.chat')
      ok(!f.wider && !f.past && !f.sideways && !f.cut, `${at}: the chat with its labels fits the phone`, f)
    }
    // Its model button: Auto, and Auto first in its menu, ticked, saying what it does.
    await until(async () => (await p.locator('.model-chip .mc-name').innerText().catch(() => '')) === 'Auto', 15000, 300)
    await p.locator('.model-chip').click()
    await p.locator('.model-pop').waitFor({ timeout: 5000 })
    const menu = await p.evaluate(() => {
      const items = [...document.querySelectorAll('.model-pop [role="menuitemradio"], .model-pop [data-mf-group]')]
      const a = items[0]
      return { first: a?.querySelector('.acct-name')?.innerText.trim(), checked: a?.getAttribute('aria-checked'), says: a?.querySelector('.acct-desc')?.innerText.trim(), h: Math.round(a?.getBoundingClientRect().height || 0),
        autos: [...document.querySelectorAll('.model-pop .acct-name')].filter((e) => e.innerText.trim() === 'Auto').length, head: document.querySelector('.model-pop .acct-sec')?.textContent.trim() }
    })
    ok(menu.first === 'Auto' && menu.checked === 'true' && menu.says === 'Claude first, then gemma3:4b on this computer at a limit or offline' && menu.autos === 1 && menu.head === 'Which model answers' && (!phone || menu.h >= 44),
      `${at}: the model menu, Which model answers, has Auto first (once), ticked, saying what it starts with and falls back on${phone ? ', a whole 44 px row' : ''}`, menu)
    await p.waitForTimeout(400) // (its opening fade done)
    await p.screenshot({ path: shots(`${phone ? 'phone' : 'computer'}-${mode}-menu`) })
    if (phone) {
      const f = await phoneFaults(p, '.model-pop')
      ok(!Object.keys(f).length, `${at}: the menu fits the phone (nothing wider, past its edge, sideways or cut off; each row a whole target)`, f)
    }
    await p.keyboard.press('Escape')
    ok(!errors.length, `${at}: no page errors`, errors)
    await ctx.close()
  }

  // Home: Auto first in Any model's list, the default as it was until it's picked.
  {
    const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-home': { project: null, kind: 'chat', model: '', access: 'ask' } } })
    const chip = p.locator('.home-chips .home-chip').first()
    await until(async () => {
      await p.evaluate(() => document.querySelector('[data-tour="new-agent"]')?.click())
      return chip.waitFor({ timeout: 2000 }).then(() => true, () => false)
    }, 20000, 300)
    const before = await chip.innerText()
    await chip.click()
    await p.locator('.mf-auto').waitFor({ timeout: 10000 })
    const list = await p.evaluate(() => {
      const root = document.querySelector('.mf-auto').closest('[data-mf-root]')
      const rows = [...root.querySelectorAll('.mf-auto, [data-mf-group]')]
      return { first: rows[0]?.classList.contains('mf-auto'), says: document.querySelector('.mf-auto .mf-item-sub')?.innerText.trim(), on: document.querySelector('.mf-auto').getAttribute('aria-checked') }
    })
    ok(before.trim() !== 'Auto' && list.first && list.on === 'false' && [`Claude first, then gemma3:4b on this computer at a limit or offline`, `${gpt.label} first, then gemma3:4b on this computer at a limit or offline`].includes(list.says),
      'Home: Auto is the first entry in Any model\'s list, saying what it does; a new chat\'s default stays your first model until you pick it', { before, list })
    await p.waitForTimeout(400)
    await p.screenshot({ path: shots('home-list') })
    await p.locator('.mf-auto').click()
    ok(await until(async () => (await chip.innerText()).trim() === 'Auto', 5000), 'picked: Home\'s chip says Auto', await chip.innerText())
    ok(!errors.length, 'Home: no page errors', errors)
    await ctx.close()
  }
} finally {
  await b?.close().catch(() => {})
  kit.stop()
  ollama.stop()
  model.stop()
  proxy.close()
}

// ---------- No model at all ----------
{
  const bare = await startKit('chat-auto-none', { env: { LM_STUDIO_BASE_URL: 'http://127.0.0.1:9/v1', OLLAMA_HOST: 'http://127.0.0.1:9' } })
  try {
    await bare.api('/setup', { name: 'Tester' })
    const cm = await bare.api('/chat/models?refresh=1')
    ok(!cm.models.length && !cm.auto?.chat?.first, 'no model reached: none listed, and Auto has nothing to start with', cm)
    const c = await bare.api('/chats', { kind: 'chat', model: 'auto', prompt: 'Is anyone there?' })
    const t = await until(async () => { const m = (await bare.api(`/agents/${encodeURIComponent(c.paneId)}/transcript`).catch(() => null))?.messages || []; return m.some((x) => x.role === 'assistant') && m }, 30000, 300)
    const reply = t && t.find((x) => x.role === 'assistant')
    ok(t && t.some((x) => x.role === 'user' && x.text === 'Is anyone there?') && reply?.failed && /^No model to talk to yet\. Add an API key in .*Model Providers, start Ollama or LM Studio, or sign in to an agent/.test(reply.text),
      'no model at all: the chat shows your message and says there\'s no model and what to do, never nothing', t)
    const plain = await bare.api('/chats', { kind: 'chat', prompt: 'And without Auto?' })
    const t2 = await until(async () => { const m = (await bare.api(`/agents/${encodeURIComponent(plain.paneId)}/transcript`).catch(() => null))?.messages || []; return m.some((x) => x.role === 'assistant') && m }, 30000, 300)
    ok(t2 && t2.find((x) => x.role === 'assistant')?.failed && /No model to talk to yet/.test(t2.find((x) => x.role === 'assistant').text), 'and a chat on no model in particular says the same in Chat, not only in its terminal', t2)
  } finally { bare.stop() }
}

const st = done()
process.exit(st.fail ? 1 : 0)
