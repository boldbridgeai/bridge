// Going from one model to another in a conversation that's already going, with models on this computer
// among them, in the app as you'd do it (the chat's model button) and in every direction:
//   Bridge AI's own chat: from one model on this computer to another, to one with a key, to Auto and
//     back, in place: the same conversation, which the next model has; also picked while it answers,
//     and a model that isn't downloaded, said why.
//   Hand Off from that chat to an agent on a model on this computer, and from such an agent to a chat.
//   An agent on a model on this computer to another one: restarted, its conversation kept.
// With stand-ins for llama-server, the agents and OpenAI; nothing real is run or asked.
import fs from 'node:fs'
import path from 'node:path'
import { checks, until, sleep, browser, page, shot, startModel } from '../lib/harness.mjs'
import { localKit, E4B, OSS, IS_WIN } from '../lib/localagents.mjs'
import { openPicker, pickerRows, pickerSide, pickerSides, pickModel } from '../lib/picker.mjs'

const { ok, skip, done } = checks('local-switch')
if (IS_WIN) { skip('switching to a model on this computer', 'the agents\' stand-ins are shell scripts'); done(); process.exit(0) }

const cloud = await startModel('local-switch')
const kit = await localKit('local-switch', { marks: { 'gemma-4-e4b': ['claude', 'codex', 'opencode'], 'gpt-oss-20b': ['codex', 'claude'] }, agents: ['claude', 'codex'], env: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${cloud.url}/v1`, BRIDGE_LLM_IDLE_MS: '60000', BRIDGE_LLAMA_LOAD_MS: '700' } })
const { b, which } = await browser()
const enc = encodeURIComponent
const chats = () => kit.lines(path.join(kit.data, 'llama.log')).filter((l) => l.chat)
const launches = () => kit.lines(path.join(kit.data, 'llama.log')).filter((l) => l.launch).map((l) => (String(JSON.stringify(l)).includes('gpt-oss') ? OSS : E4B))
const said = async (pane) => ((await kit.api(`/agents/${enc(pane)}/transcript`).catch(() => null))?.messages || []).filter((m) => m.role === 'assistant')
const openAgent = (p, id) => p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), id)
let last = 0
const ask = async (pane, text) => {
  await kit.rested(pane)
  await sleep(Math.max(0, last + 3200 - Date.now()))
  const n = (await said(pane)).length
  await kit.api(`/agents/${enc(pane)}/prompt`, { text })
  last = Date.now()
  return until(async () => { const a = await said(pane); return a.length > n ? a.at(-1) : null }, 30000, 200)
}
try {
  const shop = kit.project('shop')
  fs.writeFileSync(path.join(kit.home, '.claude.json'), JSON.stringify({ projects: { [shop]: { hasTrustDialogAccepted: true } } }))
  await kit.api('/projects', { path: shop }).catch(() => {})
  const chat = (await kit.api('/chats', { kind: 'chat', model: OSS, prompt: 'Remember the word marmalade' })).paneId
  ok((await until(async () => (await said(chat)).at(-1), 30000, 200))?.by?.name === 'GPT-OSS 20B', 'a chat on a model on this computer answers', await said(chat))
  await kit.rested(chat)

  const { p, errors } = await page(b, kit.url, {})
  await openAgent(p, chat)
  const chip = p.locator('.model-chip').first()
  await chip.waitFor({ timeout: 20000 })
  const words = () => chip.innerText().then((t) => t.trim())
  // What's said over the message box after a pick, if anything.
  const pane = p.locator('.console').first()
  const on = (name, ms = 12000) => until(async () => (await words()).includes(name) && !(await chip.getAttribute('class')).includes('busy'), ms, 100)
  await on('GPT-OSS 20B')

  // ---------- In Bridge AI's own chat ----------
  await openPicker(p, chip)
  await until(async () => (await pickerRows(p)).some((r) => r.id === E4B), 10000)
  await pickModel(p, chip, E4B)
  ok(await on('Gemma 4 E4B'), 'another model on this computer, picked: the chat is on it', [await words(), (await pane.innerText()).slice(-300)])
  await shot(p, `${which}-localswitch-chat`)
  ok(!/hand it off/i.test(await pane.innerText()), 'with nothing about handing off')
  ok(await until(() => launches().at(-1) === E4B, 5000, 100), 'and it loads at once, before anything is asked of it', launches())
  const second = await ask(chat, 'And now?')
  ok(second?.by?.name === 'Gemma 4 E4B' && chats().at(-1).model === E4B, 'and it answers', second)
  const kept = (await kit.api(`/agents/${enc(chat)}/transcript`)).messages.filter((m) => m.role === 'user').map((m) => m.text)
  ok(kept.some((t) => /marmalade/.test(t)) && kept.some((t) => /And now/.test(t)), 'in the same conversation', kept)

  const key = (await kit.api('/chat/models?refresh=1')).models.find((m) => m.id.startsWith('openai:') && !m.more)
  await pickerSideOf(key.id)
  ok(await on(key.label), 'from there to one with a key', await words())
  const third = await ask(chat, 'Third')
  ok(third?.by?.name === key.label, 'which answers', third)
  await pickerSideOf(OSS)
  ok(await on('GPT-OSS 20B'), 'and back to one on this computer', await words())
  const fourth = await ask(chat, 'Fourth')
  ok(fourth?.by?.name === 'GPT-OSS 20B', 'which answers', fourth)

  // Picked while it answers: it finishes, then goes on with the other.
  await sleep(Math.max(0, last + 3200 - Date.now()))
  await kit.api(`/agents/${enc(chat)}/prompt`, { text: 'write for 4 s' })
  last = Date.now()
  await until(() => chats().at(-1).user === 'write for 4 s', 15000, 100)
  await pickModel(p, chip, E4B)
  ok(await on('Gemma 4 E4B', 12000), 'picked while it answers: once that\'s done, though it was on it before', [await words(), await chip.getAttribute('class')])
  const fifth = await ask(chat, 'Fifth')
  ok(fifth?.by?.name === 'Gemma 4 E4B', 'and the other goes on', fifth)
  const gone = await kit.api(`/agents/${enc(chat)}/model`, { model: 'bridge:gemma-4-e2b' }).catch((e) => e)
  ok(gone instanceof Error && /isn't downloaded on this computer\. Download it in Open Models/.test(gone.message), 'one that isn\'t downloaded: said, with what to do', gone.message || gone)

  // ---------- Hand Off ----------
  await openPicker(p, chip)
  await until(async () => (await pickerSides(p)).some((s) => /Hand off to Codex/.test(s.name)), 10000)
  await pickerSide(p, /Hand off to Codex/)
  await until(async () => (await pickerRows(p)).some((r) => r.id === OSS), 8000)
  await p.locator(`.mpk-item[data-model="${OSS}"]`).first().click()
  const ho = p.locator('.ho-pop')
  await ho.waitFor({ timeout: 8000 })
  await shot(p, `${which}-localswitch-handoff`)
  const go = ho.locator('.ho-foot .primary')
  await until(() => go.isEnabled(), 8000, 50)
  await go.click()
  const cx = await until(async () => (await kit.api('/fleet')).agents.find((x) => x.kind === 'codex'), 25000)
  ok(cx?.accountId === 'codex-local' && cx.model === OSS, 'handed from the chat to Codex on a model on this computer', cx && { m: cx.model, a: cx.accountId })
  const began = await until(async () => { const t = JSON.stringify(await kit.api(`/agents/${enc(cx.paneId)}/transcript`).catch(() => '')); return /marmalade/.test(t) ? t : null }, 25000, 300)
  const told = await until(() => kit.asked().some((x) => /handover from Bridge AI's chat\]/.test(x.said)), 25000, 200)
  ok(!!began && told && !kit.asked().some((x) => /Any model/.test(x.said)), 'which starts with what was said, and with who said it', kit.asked().at(-1)?.said?.slice(0, 200))
  ok(!(await ho.count()), 'and the panel is gone')
  await kit.rested(cx.paneId)
  ok(await until(async () => /Codex|GPT-OSS 20B/.test(await chip.innerText()) && (await p.locator('.console').count()) >= 1, 8000), 'the new one in view')

  // ---------- An agent on one ----------
  const claude = await kit.start('claude', E4B, { cwd: shop })
  await openAgent(p, claude)
  await on('Gemma 4 E4B')
  await pickModel(p, chip, OSS)
  ok(await on('GPT-OSS 20B', 25000), 'an agent on one, to another: it goes on there', [await words(), (await pane.innerText()).slice(-300)])
  const back = (await kit.api('/fleet')).agents.find((x) => x.kind === 'claude')
  const toChat = await kit.api(`/agents/${enc(back.paneId)}/handoff`, { to: 'chat', model: E4B, keep: true }).catch((e) => e)
  ok(!(toChat instanceof Error) && await until(async () => (await kit.agent(toChat.paneId))?.model === E4B, 15000), 'and hands off to one on a model on this computer', toChat.message || toChat)
  ok(!errors.length, 'no page errors', errors)

  // Any row by its id, whichever side of the picker it's on.
  async function pickerSideOf(id) {
    await kit.rested(chat)
    await openPicker(p, chip)
    await until(async () => (await pickerSides(p)).length > 1, 8000)
    if (!await until(async () => (await pickerRows(p)).some((r) => r.id === id), 1500)) for (const s of await pickerSides(p)) {
      await pickerSide(p, s.key)
      if (await until(async () => (await pickerRows(p)).some((r) => r.id === id), 800)) break
    }
    await p.locator(`.mpk-item[data-model="${id}"]`).first().click({ timeout: 5000 })
  }
} catch (e) {
  ok(false, 'the suite ran to its end', `${e.stack?.slice(0, 900)}\n${kit.log().slice(-1200)}`)
} finally {
  await b.close()
  cloud.stop?.()
  kit.stop()
}
const st = done()
process.exit(st.fail ? 1 : 0)
