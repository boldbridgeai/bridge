// What Bridge AI uses of this computer, left open all day (server/footprint.js, letgo.js, power.js,
// desktop/footprint.js; Settings › About & Updates › What Bridge AI Uses):
// - the desktop app's own processes and the power, from Electron's getAppMetrics and powerMonitor,
//   stood in for (as meeting-long does for strain.js): the app, each window you can see, the
//   graphics process, a page kept ready in the background; on battery or plugged in, told as it
//   changes; asked afresh over the app's feed when the page looks; a window closed from the page only
//   when it's an agent's (never the main window); nothing told by an app that can't say;
// - the page: memory now, today's peak, the processor, and what uses the most, in plain words (no
//   process names or numbers), with Stop the local model, Let go now and Close that window, each
//   doing what it says; what can't be measured here (no desktop app: no windows, no battery) not
//   shown; at a phone's width, nothing wider than the screen;
// - the models letting go when idle: the local model (the llama.cpp stand-in) and speech to text
//   (the sherpa-onnx stand-in), each holding memory as a loaded model does, let go by themselves
//   after the setting's idle time (a "minute" is 2.5 s here: 10 of them while the page is looked
//   at, then 1), shown striped with what they held;
//   off, kept loaded, and on again, let go; "Loading the model…" while one loads again; a
//   dictation's warm-up answered once speech is in;
// - on battery: background work waits three times as long (power.js), the page says so, and with
//   Do Less on Battery off, says that instead;
// - the desktop app's card, told over its feed when a meeting starts (event: calls), rather than
//   asking every two seconds.
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { startKit, startSpeechModels, checks, until, sleep, browser, page, shot, TEST, ROOT, OUT } from '../lib/harness.mjs'

const { ok, done } = checks('what-uses')
const require = createRequire(import.meta.url)
const MINUTE = 2500 // a minute of the setting, here
const MODEL_FILE = 'gemma-4-E2B-it-Q4_0.gguf'
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const speech = await startSpeechModels('what-uses')
const kitWith = (name, more = {}) => startKit(name, {
  config: { llmModel: 'gemma-4-e2b', letGo: { on: true, minutes: 10 }, ...more.config },
  env: ({ bin, data }) => {
    // Gemma 4 E2B "downloaded": a small file standing in, at the size the list here says.
    fs.mkdirSync(path.join(data, 'models', 'llm', 'gemma-4-e2b'), { recursive: true })
    fs.writeFileSync(path.join(data, 'models', 'llm', 'gemma-4-e2b', MODEL_FILE), Buffer.alloc(4096, 1))
    const list = path.join(path.dirname(bin), 'llm-models.json')
    fs.writeFileSync(list, JSON.stringify({ 'gemma-4-e2b': { files: [{ name: MODEL_FILE, bytes: 4096, sha256: '0'.repeat(64) }] } }))
    return {
      ...speech.env()({ bin }),
      BRIDGE_MACHINE: JSON.stringify({ memGB: 16 }), BRIDGE_LLM_MODELS: list, BRIDGE_LLAMA_SERVER: path.join(TEST, 'stand-ins', 'llama-server.mjs'), BRIDGE_LLAMA_LOG: path.join(path.dirname(bin), 'llama.log'),
      BRIDGE_LLAMA_HOLD_MB: '160', BRIDGE_LLAMA_LOAD_MS: '2500', BRIDGE_SHERPA_HOLD_MB: '120', BRIDGE_SHERPA_LOAD_MS: '1500',
      BRIDGE_LETGO_MINUTE_MS: String(MINUTE), BRIDGE_FOOTPRINT_EVERY_MS: '60000',
    }
  },
})
// A WAV of a second of tone, for speech to text.
const wav = (seconds = 1) => {
  const n = Math.round(seconds * 16000)
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / 16000) * 8000), 44 + i * 2)
  return b
}

// Settings › About & Updates, once the page is up (asked again until it opens: a page still
// starting misses the first ask).
const openAbout = (p) => until(async () => {
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'about' } })))
  return (await p.locator('.uses').count()) > 0
}, 20000, 1000)

// ---------- On battery (power.js) ----------
{
  const power = await import('../../server/power.js')
  power.configure({})
  const before = power.every(15000)
  power.set(true)
  const less = power.every(15000)
  power.configure({ battery: { lighter: false } })
  const off = power.every(15000)
  power.configure({})
  power.set(false)
  ok(before === 15000 && less === 45000 && off === 15000 && power.every(15000) === 15000, 'on battery, background work waits three times as long; with Do Less on Battery off, or plugged in, as usual', { before, less, off })
}

const kit = await kitWith('what-uses')
const { b, which } = await browser()
const pages = []
let desk = null
const feed = new AbortController()
try {
  await kit.api('/setup', { name: 'Tester' })

  // ---------- The desktop app's own (desktop/footprint.js, Electron stood in for) ----------
  const pm = Object.assign(new EventEmitter(), { battery: false, isOnBatteryPower() { return this.battery } })
  const wins = new Map()
  const win = (id, kind, title, pid, mb, o = {}) => wins.set(id, { id, kind, title, pid, mb, cpu: 0, shown: true, gone: false, ...o, isDestroyed() { return this.gone }, isVisible() { return this.shown }, getTitle() { return this.title }, close() { this.gone = true; wins.delete(this.id) } })
  win(1, 'main', 'Bridge AI', 90001, 310)
  win(2, 'agent', 'Billing export', 90002, 220)
  win(3, 'dictation', 'Bridge AI', 90003, 60, { shown: false, url: 'http://127.0.0.1/?dictate=1' })
  let tick = 0
  const app = {
    getAppMetrics: () => {
      tick++
      const m = (pid, type, mb) => ({ pid, type, memory: { workingSetSize: mb * 1024 }, cpu: { percentCPUUsage: 0.2, cumulativeCPUUsage: tick * 0.25 } })
      return [m(90010, 'Browser', 140), m(90011, 'GPU', 90), m(90012, 'Utility', 30), ...[...wins.values()].map((w) => m(w.pid, 'Tab', w.mb))]
    },
  }
  const webContents = { getAllWebContents: () => [...wins.values()].map((w) => ({ w, getOSProcessId: () => w.pid, getURL: () => w.url || 'http://127.0.0.1/' })) }
  const BrowserWindow = { fromWebContents: (wc) => wc.w, fromId: (id) => wins.get(id) || null }
  const posts = []
  desk = require(path.join(ROOT, 'desktop', 'footprint.js')).create({
    app, powerMonitor: pm, BrowserWindow, webContents, URL_BASE: kit.url, every: 60_000,
    kindOf: (w) => (w.kind === 'dictation' ? null : w.kind),
    fetch: (u, o) => { posts.push({ u, ...JSON.parse(o.body) }); return fetch(u, o) },
  })
  // Its feed, as desktop/main.js reads it: what the page asks of the app, and the card's calls.
  const heard = []
  fetch(`${kit.url}/api/events`, { headers: { Accept: 'text/event-stream', 'x-bridge-desktop': '9.9.9' }, signal: feed.signal }).then(async (r) => {
    const dec = new TextDecoder()
    let buf = ''
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true })
      let i
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i)
        buf = buf.slice(i + 2)
        const ev = /^event: (\S+)$/m.exec(block)?.[1]
        if (!ev) continue
        heard.push(ev)
        if (ev === 'footprint') { const f = JSON.parse(block.split('\n').find((l) => l.startsWith('data: ')).slice(6)); if (f.close) desk.close(f.close); else desk.ask() }
      }
    }
  }).catch(() => {})
  const first = await until(() => posts[0], 5000, 100)
  const kinds = (first?.processes || []).map((p) => `${p.kind}${p.what ? `:${p.what}` : ''}${p.closable ? '*' : ''}`).sort().join()
  ok(/\/api\/system\/footprint$/.test(first?.u || '') && kinds === 'app,background:dictation,gpu,utility,window:agent*,window:main' && first.battery?.on === false && first.processes.find((p) => p.title === 'Billing export')?.mb === 220, 'the desktop app says, as it starts, each of its processes by what it is (the app, its two windows, the agent\'s closable, the graphics, a service, dictation kept ready), what each holds, and that it\'s plugged in', first)
  ok(!!(await until(() => heard.includes('calls'), 5000, 100)), 'its feed says the server tells it when the card\'s calls change, so it needn\'t ask every two seconds', heard)
  const none = []
  const mute = require(path.join(ROOT, 'desktop', 'footprint.js')).create({ app: {}, powerMonitor: pm, URL_BASE: kit.url, fetch: async () => { none.push(1) } })
  ok((await mute.tell()) === null && none.length === 0, 'an app that can\'t say its processes tells nothing')

  let r = await kit.api('/footprint')
  const part = (x, k) => x.parts.find((p) => p.kind === k)
  ok(part(r, 'windows')?.count === 2 && part(r, 'windows').mb === 530 && part(r, 'gpu')?.mb === 90 && part(r, 'background')?.mb === 60 && part(r, 'bridge')?.mb >= 170 && r.windows.find((w) => w.closable)?.title === 'Billing export' && r.measured.app && r.total >= 850, 'the page is told what each part holds: the windows, the graphics, dictation kept ready, and Bridge AI itself (its server, the app and its service)', { parts: r.parts, windows: r.windows, total: r.total })
  // (Asked afresh once what it last said is more than a few seconds old.)
  await sleep(8500)
  const told = posts.length
  await kit.api('/footprint')
  ok(posts.length > told, 'and the page looking asks the app afresh, over its feed', { before: told, after: posts.length })

  // ---------- The models, loaded, measured, and let go ----------
  await kit.api('/voice/setup', {})
  ok(!!(await until(async () => (await kit.api('/voice')).ready, 20000)), 'speech to text is ready (Parakeet, the stand-in)')
  const base = (await kit.api('/footprint')).total
  let t0 = Date.now()
  const warm = await kit.api('/voice/warm', {})
  const took = Date.now() - t0
  t0 = Date.now()
  const again = await kit.api('/voice/warm', {})
  ok(warm.warm?.was === null && took >= 1300 && again.warm?.was === 'loaded' && Date.now() - t0 < 1000, `a dictation's warm-up loads speech to text while you talk and is answered once it's in (${took} ms); the next is answered at once`, { warm, again, took })

  // The page, open on About & Updates.
  const w = await page(b, kit.url, { width: 1280, height: 900 })
  pages.push(w)
  const { p } = w
  await openAbout(p)
  const sec = p.locator('.uses')
  await sec.locator('.uses-kpi[data-kpi="now"]').waitFor({ timeout: 15000 })
  // "Loading the model…" while the local model loads again for what you asked.
  const asked = kit.api('/consult', { who: 'local', prompt: 'What is two and two?' }).catch((e) => ({ error: e.message }))
  const loading = await until(async () => (await p.locator('.model-loading').innerText().catch(() => '')).trim(), 6000, 100)
  ok(loading === 'Loading the local model…', 'while the local model loads again, the window says so: "Loading the local model…"', loading)
  const answer = await asked
  ok(/built-in answer/.test(JSON.stringify(answer)), 'and the answer comes once it\'s in', answer)
  ok(!!(await until(async () => (await p.locator('.model-loading').count()) === 0, 6000, 100)), 'then the line goes')
  await kit.api('/consult', { who: 'local', prompt: 'And three and three?' }).catch(() => null)
  const heardIt = await fetch(`${kit.url}/api/transcribe`, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav() }).then((x) => x.json())
  ok(!!heardIt.text, 'speech to text heard a recording', heardIt)
  r = await until(async () => { const x = await kit.api('/footprint'); return part(x, 'llm')?.mb >= 140 && part(x, 'speech')?.mb >= 100 && x }, 15000, 500)
  ok(!!r && part(r, 'llm').model === 'Gemma 4 E2B' && part(r, 'llm').state === 'loaded' && part(r, 'speech').model === 'Parakeet' && r.total >= base + 240, `loaded, the local model and speech to text are measured with what they hold (${part(r || { parts: [] }, 'llm')?.mb} and ${part(r || { parts: [] }, 'speech')?.mb} MB)`, r?.parts)
  const llmPid = () => { try { return fs.readFileSync(path.join(kit.dir, 'llama.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.holds).at(-1)?.pid } catch { return null } }
  const pid1 = llmPid()

  // In words, each with what to do about it.
  const row = (k) => sec.locator(`.uses-row[data-kind="${k}"]`)
  await until(async () => (await row('llm').count()) > 0 && (await row('speech').count()) > 0, 12000, 300)
  const llmText = (await row('llm').locator('.uses-what').innerText()).trim()
  const speechText = (await row('speech').locator('.uses-what').innerText()).trim()
  const winText = (await row('windows').locator('.uses-what').innerText()).trim()
  ok(/^The local model, Gemma 4 E2B, holds \d+ MB while it's loaded\./.test(llmText) && /^Speech to text, Parakeet, holds \d+ MB while it's loaded\./.test(speechText) && /^2 windows · The largest you can close, Billing export, uses 220 MB\.$/.test(winText), 'what uses the most, in words: "The local model, Gemma 4 E2B, holds … while it\'s loaded.", speech to text, and the windows with the largest one you can close', { llmText, speechText, winText })
  ok((await row('llm').getByRole('button', { name: 'Stop the local model' }).count()) === 1 && (await row('speech').getByRole('button', { name: 'Let go now' }).count()) === 1 && (await row('windows').getByRole('button', { name: 'Close that window' }).count()) === 1, 'each with the one thing to do about it: Stop the local model, Let go now, Close that window')
  const all = await sec.innerText()
  const inner = [/\bpid\b/i, /llama/i, /sherpa/i, /\bnode\b/i, /electron/i, /renderer/i, /utility/i, /\bGPU\b/, /\b9000\d\b/, new RegExp(`\\b${pid1}\\b`)].filter((re) => re.test(all))
  ok(inner.length === 0 && /Memory now/.test(all) && /Today's peak/.test(all) && /Processor/.test(all), 'nothing internal shown: no process names or numbers, only plain words; memory now, today\'s peak and the processor', inner.map(String))
  await shot(p, `what-uses-${which}`)
  fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true })
  await sec.screenshot({ path: path.join(OUT, 'shots', `what-uses-section-${which}.png`) })

  // Let go now (speech), and Stop the local model.
  await row('speech').getByRole('button', { name: 'Let go now' }).click()
  const said = await until(async () => (await sec.locator('.uses-said').innerText().catch(() => '')).trim(), 5000, 100)
  ok(said === 'Let go: Speech to text.', 'Let go now lets go of speech to text, and says so', said)
  const gone = await until(async () => (await row('speech').locator('.uses-what').innerText().catch(() => '')).trim().match(/^Speech to text, Parakeet, let go of its memory at .+, and loads again when it's next needed\.$/), 8000, 300)
  const held = (await row('speech').locator('.uses-mb').innerText().catch(() => '')).trim()
  ok(!!gone && /^0 of \d+ MB$/.test(held) && (await sec.locator('.uses-gone[data-kind="speech"] .uses-bar.ghost').count()) === 1, 'and shows what it held, striped ("0 of …"), and that it loads again when needed', { said: gone?.[0], held })
  await row('llm').getByRole('button', { name: 'Stop the local model' }).click()
  ok(!!(await until(() => pid1 && !alive(pid1), 8000, 200)), 'Stop the local model ends it, and its memory goes back', pid1)

  // Close that window: the agent's window, by the app; never the main window.
  await row('windows').getByRole('button', { name: 'Close that window' }).click()
  ok(!!(await until(() => !wins.has(2), 6000, 100)), 'Close that window closes the agent\'s window, through the desktop app')
  await kit.api('/footprint/close-window', { id: 1 })
  await sleep(500)
  ok(wins.has(1), 'and the main window is never closed from there')
  r = await until(async () => { const x = await kit.api('/footprint'); return part(x, 'windows')?.count === 1 && x }, 8000, 500)
  ok(!!r && (await until(async () => (await row('windows').locator('.uses-what').innerText().catch(() => '')).trim() === 'One window' && (await row('windows').locator('.uses-mb').innerText().catch(() => '')).trim() === '310 MB', 12000, 500)), 'one window left: said so', r?.parts)

  // ---------- Let go by themselves, after the idle time ----------
  await sec.locator('.uses-after select').selectOption('1')
  ok(!!(await until(async () => (await kit.api('/settings')).user.letGo?.minutes === 1, 5000, 200)), 'how long a model waits idle is picked there (a minute)')
  await kit.api('/consult', { who: 'local', prompt: 'Two and two?' })
  await fetch(`${kit.url}/api/transcribe`, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav() })
  const pid2 = llmPid()
  const loaded = await until(async () => { const x = await kit.api('/footprint'); return part(x, 'llm')?.mb >= 140 && part(x, 'speech')?.mb >= 100 && x }, 10000, 300)
  const idle = await until(async () => { const x = await kit.api('/footprint'); return !part(x, 'llm') && !part(x, 'speech') && x }, MINUTE * 4, 300)
  ok(!!loaded && !!idle && !alive(pid2) && idle.total <= base + 100 && idle.gone.some((g) => g.kind === 'llm') && idle.gone.some((g) => g.kind === 'speech'), `let alone for the idle time, both let go by themselves, and the memory goes back (${loaded?.total} MB loaded, ${idle?.total} after, ${base} before)`, { loaded: loaded?.total, idle: idle?.total, base, gone: idle?.gone })
  ok(/let go of its memory after a minute idle/.test(kit.log()), 'the log says each let go after its idle time', kit.log().split('\n').filter((l) => /let go/.test(l)).slice(-3))

  // Off: kept loaded. On again: let go.
  const off = sec.locator('.uses-letgo input[type=checkbox]')
  await off.uncheck()
  ok(!!(await until(async () => (await kit.api('/settings')).user.letGo?.on === false, 5000, 200)), 'Let models go when idle, turned off, is saved')
  await kit.api('/consult', { who: 'local', prompt: 'Kept?' })
  const pid3 = llmPid()
  await sleep(MINUTE * 2.2)
  ok(alive(pid3) && part(await kit.api('/footprint'), 'llm')?.state === 'loaded', 'off, the local model stays loaded past the idle time', pid3)
  await off.check()
  ok(!!(await until(() => !alive(pid3), MINUTE * 4, 300)), 'on again, it lets go after the idle time')
  await sec.locator('.uses-after select').selectOption('30')
  ok(!!(await until(async () => (await kit.api('/settings')).user.letGo?.minutes === 30, 5000, 200)), 'how long it waits is picked there (30 minutes)')
  await kit.api('/settings', { letGo: { on: true, minutes: 1 } }, 'PATCH')

  // ---------- A chat with the local model: its own, said as it loads, measured, let go ----------
  // (5 "minutes" here, 12.5 s, so the page looks while it's loaded.)
  await kit.api('/settings', { letGo: { on: true, minutes: 5 } }, 'PATCH')
  const cdir = path.join(kit.home, 'code', 'chat')
  fs.mkdirSync(cdir, { recursive: true })
  const chat = await kit.api('/agents/launch', { kind: 'chat', model: 'bridge:gemma-4-e2b', cwd: cdir, prompt: 'Hello there' })
  const onScreen = new Set()
  const chatHeld = await until(async () => {
    const sc = await kit.api(`/agents/${encodeURIComponent(chat.paneId)}/screen?lines=24`).catch(() => null)
    for (const l of String(sc?.ansi || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split('\n')) {
      if (/✻ Loading the model…/.test(l)) onScreen.add('loading')
      if (/built-in answer/.test(l)) onScreen.add('answer')
    }
    const x = await kit.api('/footprint')
    return onScreen.has('answer') && part(x, 'llm-chat')?.mb >= 140 && x
  }, 30000, 300)
  ok(onScreen.has('loading') && !!chatHeld, 'a chat with the local model runs its own: "Loading the model…" in the chat while it loads, then the answer, and it\'s measured as the chat\'s', { onScreen: [...onScreen], parts: chatHeld?.parts })
  const chatText = await until(async () => (await row('llm-chat').locator('.uses-what').innerText().catch(() => '')).trim().match(/^A chat with the local model holds \d+ MB while it's loaded, and lets go after 5 idle minutes\./), 12000, 500)
  ok(!!chatText, 'said so in words, with when it lets go', chatText?.[0])
  ok(!!(await until(async () => !part(await kit.api('/footprint'), 'llm-chat'), MINUTE * 12, 500)), 'and the chat\'s model lets go after the idle time too, as the setting says')
  await kit.api('/settings', { letGo: { on: true, minutes: 1 } }, 'PATCH')

  // ---------- On battery ----------
  pm.battery = true
  pm.emit('on-battery')
  r = await until(async () => { const x = await kit.api('/footprint'); return x.battery.on && x }, 5000, 200)
  ok(!!r && r.battery.lighter && r.measured.battery && /On battery: Bridge AI does less in the background/.test(kit.log()), 'the computer going on battery is told at once, and the server does less in the background', r?.battery)
  const note = await until(async () => (await sec.locator('.uses-battery').innerText().catch(() => '')).trim(), 15000, 500)
  ok(/^On battery, so Bridge AI does less in the background: it checks your other computers, meetings coming up and long sessions a third as often/.test(note || ''), 'and the page says what it does less of', note)
  await sec.screenshot({ path: path.join(OUT, 'shots', `what-uses-battery-${which}.png`) })
  await sec.locator('.uses-lighter input[type=checkbox]').uncheck()
  const asUsual = await until(async () => (await sec.locator('.uses-battery').innerText().catch(() => '')).trim().startsWith('On battery. Do Less on Battery is off') && (await kit.api('/footprint')).battery.lighter === false, 8000, 300)
  ok(!!asUsual, 'Do Less on Battery off: as usual, and said so')
  await sec.locator('.uses-lighter input[type=checkbox]').check()
  pm.battery = false
  pm.emit('on-ac')
  ok(!!(await until(async () => !(await kit.api('/footprint')).battery.on, 5000, 200)), 'plugged in again: told at once')

  // ---------- The card's calls, told ----------
  const n = heard.filter((e) => e === 'calls').length
  const m = await kit.api('/meetings', { title: 'Standup', call: false })
  ok(!!(await until(() => heard.filter((e) => e === 'calls').length > n, 5000, 100)), 'a meeting starting is told to the desktop app\'s card at once')
  await kit.api(`/meetings/${m.id}/stop`, {}).catch(() => {})

  // ---------- At a phone's width ----------
  const ph = await page(b, kit.url, { phone: true })
  pages.push(ph)
  await openAbout(ph.p)
  await ph.p.locator('.uses .uses-kpi').first().waitFor({ timeout: 15000 })
  const wide = await ph.p.evaluate(() => { const s = document.querySelector('.uses'); const r = s.getBoundingClientRect(); return { right: Math.round(r.right), vw: window.innerWidth, scroll: document.scrollingElement.scrollWidth > window.innerWidth + 1 } })
  ok(wide.right <= wide.vw && !wide.scroll, 'on a phone, the section fits the screen', wide)
  await ph.p.locator('.uses').screenshot({ path: path.join(OUT, 'shots', `what-uses-phone-${which}.png`) })
  ok(w.errors.length === 0 && ph.errors.length === 0, 'no page errors', [...w.errors, ...ph.errors])
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2000))
} finally {
  feed.abort()
  desk?.stop()
  for (const x of pages) await x.ctx.close().catch(() => {})
  kit.stop()
}

// ---------- Without the desktop app (a browser on its own) ----------
// What only the app can say isn't shown: no windows, no battery.
const bare = await kitWith('what-uses-bare')
try {
  await bare.api('/setup', { name: 'Tester' })
  const r = await bare.api('/footprint')
  const x = await page(b, bare.url)
  await openAbout(x.p)
  await x.p.locator('.uses .uses-kpi').first().waitFor({ timeout: 15000 })
  const kindsShown = await x.p.locator('.uses-row').evaluateAll((els) => els.map((e) => e.dataset.kind))
  ok(!r.measured.app && !r.measured.battery && !kindsShown.includes('windows') && !kindsShown.includes('gpu') && (await x.p.locator('.uses-lighter').count()) === 0 && kindsShown.includes('bridge'), 'with no desktop app to say them, no windows or battery are shown, only what this computer can measure', { kindsShown, measured: r.measured })
  await x.ctx.close()
} finally { bare.stop(); speech.stop(); await b.close() }
process.exit(done().fail ? 1 : 0)
