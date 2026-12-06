// A style for each app, and snippets with the dictionary (Settings › Meetings & Voice › Dictation).
//   The rules (shared/dictation/styles.js, snippets.js, server/dictation.js): the style for an app
//   by its bundle ID (each default, JetBrains' by its maker, one by its name with no bundle ID, an
//   unknown app none), yours over the defaults (a default changed, one set to no style, an app of
//   yours, one bundle ID of a default's set apart), turned off; what's kept of yours; Casual's end;
//   the prompt's line for Formal and Casual (none for an app with no style, nor for Exact). Snippets:
//   the whole dictation as one phrase (any case, its punctuation), one among other words, never
//   inside another word, the longest first, a full stop after one kept or not, text with $ and lines
//   kept as they are, another alphabet; what's kept of the list.
//   The server, with a stand-in llama-server for the local model: Exact answered as it came with no
//   model asked, Casual and Formal told to the model, no style as before, yours over the defaults,
//   turned off (as before everywhere); the apps you dictated into lately, and on a computer that
//   can't tell which app is in front (not a Mac), none of it; the words Bridge AI gets wrong, from
//   meeting memory.
//   The dictation window, the desktop app simulated: Terminal word for word (no model, no capital or
//   full stop), Slack casual (no full stop), Mail formal, TextEdit as before; a snippet said on its
//   own (no model) and among other words (the model sees only its phrase); with Tidy what I say off,
//   Casual's end and snippets all the same; A Style for Each App off: as before.
//   Settings › Dictation, in both browsers: Words and Snippets (a snippet added, refused when it's
//   the same phrase or no phrase, changed, taken out; a word added to Memory and listed, one put right
//   from a dictation listed, one taken out of Memory or only its mishearings); A Style for Each App
//   (the defaults by style, Slack set to Formal and back, an app you dictated into added and taken
//   out, turned off, greyed while dictation from other apps is off, not there where the app in front
//   can't be told); light and dark; the way there from Meetings' Names and terms. On a phone: both
//   lists, a snippet added and a style picked, nothing wider than the screen, every target 40 px, no
//   field that zooms; at 375 px, Add an app's menus 16 px selects with what's picked shown over
//   each at the size of the rows around them (.pick-face, as Home's menus), and the form's words
//   the size of its fields (16 px, as Home's filters).
//   Back Up & Move: the snippets and styles in its settings, and the words in Memory, carried to
//   another computer and applied there.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { startKit, checks, until, sleep, OUT, TEST, freePort, browser, page, shot, noServiceWorker, phoneFaults, IS_MAC } from '../lib/harness.mjs'
import { styleFor, casualEnd, mine, DEFAULT_APPS } from '../../shared/dictation/styles.js'
import { wholeSnippet, expandSnippets, snippetsOf } from '../../shared/dictation/snippets.js'

const { ok, done } = checks('dictation-styles')
const STAND_IN = path.join(TEST, 'stand-ins', 'llama-server.mjs')
process.env.BRIDGE_HOME = path.join(OUT, 'kits', 'dictation-styles-rules')
const { tidyPrompt, STYLE_LINES } = await import('../../server/dictation.js')

// ---------- The rules: a style for each app ----------
{
  const at = (bundle, name = '') => styleFor({ bundle, name }, {})
  const formal = ['com.apple.mail', 'com.microsoft.Outlook', 'com.apple.iWork.Pages', 'com.microsoft.Word']
  const casual = ['com.tinyspeck.slackmacgap', 'com.apple.MobileSMS', 'net.whatsapp.WhatsApp', 'desktop.WhatsApp', 'com.hnc.Discord', 'com.microsoft.teams2', 'com.microsoft.teams']
  const exact = ['com.apple.Terminal', 'com.googlecode.iterm2', 'com.microsoft.VSCode', 'com.microsoft.VSCodeInsiders', 'com.apple.dt.Xcode', 'com.todesktop.230313mzl4w4u92', 'com.jetbrains.intellij', 'com.jetbrains.pycharm.ce', 'com.google.android.studio', 'com.mitchellh.ghostty', 'dev.warp.Warp-Stable']
  ok(formal.every((b) => at(b) === 'formal'), 'Formal by default: Mail, Outlook, Pages, Word', formal.map((b) => at(b)))
  ok(casual.every((b) => at(b) === 'casual'), 'Casual by default: Slack, Messages, WhatsApp (both), Discord, Teams (both)', casual.map((b) => at(b)))
  ok(exact.every((b) => at(b) === 'exact'), 'Exact by default: Terminal, iTerm, VS Code, Xcode, Cursor, every JetBrains IDE (by its maker) and Android Studio, other terminals', exact.map((b) => at(b)))
  ok(['co.zeit.hyper', 'org.tabby', 'io.alacritty'].every((b) => at(b) === 'exact') && styleFor({ name: 'powershell' }) === 'exact' && styleFor({ name: 'gnome-terminal-server' }) === 'exact', 'and any other terminal Ask From Any App knows, by its bundle ID or its program\'s name', ['co.zeit.hyper', 'org.tabby', 'io.alacritty'].map((b) => at(b)))
  ok(at('COM.TINYSPECK.SLACKMACGAP') === 'casual' && at('com.apple.TextEdit', 'TextEdit') === null && at('com.google.Chrome', 'Google Chrome') === null && at('com.jetbrainsx.thing') === null && at('com.apple.mailx') === null, 'a bundle ID in any case; an app with none (TextEdit, a browser) and a look-alike bundle ID: no style')
  ok(styleFor({ name: 'Mail' }) === 'formal' && styleFor({ name: 'slack' }) === 'casual' && styleFor({ name: 'Notes' }) === null && styleFor(null) === null && styleFor({}) === null, 'with no bundle ID, by the default\'s name; no app at all: none')
  const d = { apps: [{ id: 'slack', style: 'formal' }, { id: 'mail', style: 'none' }, { bundle: 'com.apple.TextEdit', name: 'TextEdit', style: 'exact' }, { bundle: 'com.microsoft.VSCodeInsiders', name: 'Code - Insiders', style: 'casual' }, { name: 'Notes', style: 'casual' }] }
  ok(styleFor({ bundle: 'com.tinyspeck.slackmacgap' }, d) === 'formal' && styleFor({ bundle: 'com.apple.mail' }, d) === null && styleFor({ bundle: 'com.apple.TextEdit' }, d) === 'exact' && styleFor({ name: 'Notes', bundle: 'com.apple.Notes' }, d) === 'casual', 'yours over the defaults: Slack set to Formal, Mail to no style, TextEdit (yours) Exact, an app of yours by its name')
  ok(styleFor({ bundle: 'com.microsoft.VSCodeInsiders' }, d) === 'casual' && styleFor({ bundle: 'com.microsoft.VSCode' }, d) === 'exact', 'one bundle ID of a default\'s set apart (VS Code Insiders Casual): the rest of the default as it was')
  ok(['com.apple.Terminal', 'com.tinyspeck.slackmacgap', 'com.apple.mail', 'com.apple.TextEdit'].every((b) => styleFor({ bundle: b }, { ...d, styles: false }) === null), 'turned off: no style for any app (as before everywhere)')
  const kept = mine({ apps: [{ id: 'slack', style: 'casual' }, { id: 'slack', style: 'exact' }, { id: 'nope', style: 'formal' }, { bundle: '../etc', name: 'x', style: 'formal' }, { bundle: 'com.a.b', name: 'B', style: 'loud' }, null, 'x', { name: '  ', style: 'formal' }, { bundle: 'com.a.c', name: 'C', style: 'none' }] })
  ok(JSON.stringify(kept) === JSON.stringify([{ id: 'slack', style: 'casual' }, { name: 'x', style: 'formal' }, { bundle: 'com.a.c', name: 'C', style: 'none' }]), 'what\'s kept of yours: the first for each, a known default, a style or none; a bundle ID that isn\'t one is a name only (never a path)', kept)
  ok(mine({ apps: Array.from({ length: 150 }, (_, i) => ({ bundle: `com.x.a${i}`, name: `A${i}`, style: 'casual' })) }).length === 100, 'at most 100 of yours')
  ok(new Set(DEFAULT_APPS.map((e) => e.id)).size === DEFAULT_APPS.length && DEFAULT_APPS.every((e) => ['formal', 'casual', 'exact'].includes(e.style) && e.bundles.length), 'the defaults: each its own id, a style and its bundle IDs')
  ok(casualEnd('Sounds good.') === 'Sounds good' && casualEnd('See you at 5. Thanks.') === 'See you at 5. Thanks' && casualEnd('Wait...') === 'Wait...' && casualEnd('Really?') === 'Really?' && casualEnd('Yes!') === 'Yes!' && casualEnd('ok') === 'ok', 'Casual\'s end: the full stop at the end goes; an ellipsis, a question or an exclamation stays')
  const plain = tidyPrompt('hi').system
  const f = tidyPrompt('hi', { app: 'Mail', style: 'formal' }).system
  const c = tidyPrompt('hi', { app: 'Slack', style: 'casual' }).system
  ok(f.startsWith(plain) && f.includes(`It's going into Mail. ${STYLE_LINES.formal}`) && /full sentences/.test(f) && /keep their words/.test(f), 'Formal: after the instructions, it\'s going into Mail, in full sentences, keeping their words', f.slice(plain.length))
  ok(c.includes(`It's going into Slack. ${STYLE_LINES.casual}`) && /casual/.test(c) && /leave off the full stop at the end/.test(c), 'Casual: it\'s going into Slack, keep it light, no full stop at the end', c.slice(plain.length))
  ok(tidyPrompt('hi', { app: 'TextEdit' }).system === plain && tidyPrompt('hi', { app: 'Terminal', style: 'exact' }).system === plain && !STYLE_LINES.exact, 'no style (TextEdit), or Exact: nothing added (Exact never goes to a model at all)')
  const named = tidyPrompt('we ship it', { app: 'Slack', style: 'casual', names: 'Names and terms they use…\n- Northwind: the customer' })
  ok(named.system.indexOf(STYLE_LINES.casual) < named.system.indexOf('Northwind') && named.system.endsWith('never add one that wasn\'t said.'), 'the style before meeting memory\'s names, which stay last')
}

// ---------- The rules: snippets ----------
{
  const S = [
    { say: 'my address', text: '221B Baker Street, London NW1 6XE' },
    { say: 'my work address', text: '1 Market Street, Suite 400' },
    { say: 'my calendar link', text: 'https://cal.example.com/dana' },
    { say: 'sign off', text: 'Best,\nDana.' },
    { say: "John's number", text: '+44 20 7946 0000' },
    { say: 'price', text: 'costs $& and $1 — $$' },
    { say: 'mi dirección', text: 'Calle Mayor 1, Madrid' },
  ]
  ok(wholeSnippet('my address', S) === S[0].text && wholeSnippet('My address.', S) === S[0].text && wholeSnippet('  MY ADDRESS!  ', S) === S[0].text && wholeSnippet('my-address', S) === S[0].text, 'said on its own: its text, as it is, whatever its case, punctuation or a hyphen')
  ok(wholeSnippet('my address please', S) === null && wholeSnippet('address', S) === null && wholeSnippet('', S) === null && wholeSnippet('my address', []) === null, 'not on its own (more words, part of a phrase, nothing): not the whole of it')
  ok(expandSnippets('Send it to my address.', S) === 'Send it to 221B Baker Street, London NW1 6XE.' && expandSnippets('My address is fine', S) === '221B Baker Street, London NW1 6XE is fine', 'among other words: replaced, a full stop after it kept, any case', [expandSnippets('Send it to my address.', S), expandSnippets('My address is fine', S)])
  const inside = ['My addresses are old.', 'Submy address here.', 'Tell me my address\'s format.', 'myaddress is one word', 'my_address in code']
  ok(inside.every((x) => expandSnippets(x, S) === x), 'never inside another word: my addresses, submy address, my address\'s, myaddress, my_address left as they are', inside.map((x) => expandSnippets(x, S)))
  ok(expandSnippets('Use my work address today.', S) === 'Use 1 Market Street, Suite 400 today.', 'the longest first: my work address, not my address inside it')
  ok(expandSnippets('Book a time with my calendar link.', S) === 'Book a time with https://cal.example.com/dana' && expandSnippets('Thanks. Sign off.', S) === 'Thanks. Best,\nDana.', 'a full stop after one ending in a link, or in a full stop of its own: left off; lines kept', [expandSnippets('Book a time with my calendar link.', S), expandSnippets('Thanks. Sign off.', S)])
  ok(expandSnippets('Call John\'s number now', S) === 'Call +44 20 7946 0000 now' && expandSnippets('Call john s number', S) === 'Call +44 20 7946 0000', 'a phrase with an apostrophe, said with it or without', expandSnippets('Call john s number', S))
  ok(expandSnippets('The price', S) === 'The costs $& and $1 — $$' && wholeSnippet('Price.', S) === 'costs $& and $1 — $$', 'its text exactly as saved, $ and all')
  ok(expandSnippets('Envíalo a mi dirección.', S) === 'Envíalo a Calle Mayor 1, Madrid.' && expandSnippets('my address and my address', S) === '221B Baker Street, London NW1 6XE and 221B Baker Street, London NW1 6XE', 'another language\'s letters; each time it\'s said')
  const list = snippetsOf([{ say: 'a', text: 'x' }, { say: 'ok go', text: '  ' }, { say: 'My Address', text: 'one' }, { say: 'my address', text: 'two' }, null, { say: 'x'.repeat(100), text: 'long' }, { say: 'nums', text: 5 }])
  ok(list.length === 2 && list[0].text === 'one' && list[1].say.length === 60, 'what\'s kept of the list: a phrase of two letters or more with text, the first for a phrase, a phrase cut to 60', list)
}

// ---------- A small fake model, served from this computer (as dictation-cleanup's) ----------
const fake = (n) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) b[i] = (i * 37 + 11) & 255; return b }
const MODEL = fake(2_000_000)
const NAME = 'gemma-4-E2B-it-Q4_0.gguf'
const files = http.createServer((req, res) => { res.writeHead(404); res.end() })
const filesPort = await freePort()
await new Promise((r) => files.listen(filesPort, '127.0.0.1', r))
const catalog = path.join(OUT, 'kits', 'dictation-styles-models.json')
fs.mkdirSync(path.dirname(catalog), { recursive: true })
fs.writeFileSync(catalog, JSON.stringify({ 'gemma-4-e2b': { files: [{ name: NAME, bytes: MODEL.length, sha256: crypto.createHash('sha256').update(MODEL).digest('hex') }] } }))
const kit = await startKit('dictation-styles', {
  config: { dictation: { background: true, to: 'paste', tidy: true } },
  env: ({ bin, data }) => {
    fs.mkdirSync(path.join(data, 'models', 'llm', 'gemma-4-e2b'), { recursive: true })
    fs.writeFileSync(path.join(data, 'models', 'llm', 'gemma-4-e2b', NAME), MODEL)
    return { BRIDGE_MACHINE: JSON.stringify({ memGB: 16 }), BRIDGE_MODELS_URL: `http://127.0.0.1:${filesPort}`, BRIDGE_LLM_MODELS: catalog, BRIDGE_LLAMA_SERVER: STAND_IN, BRIDGE_LLAMA_LOG: path.join(path.dirname(bin), 'llama.log'), BRIDGE_LLM_IDLE_MS: '60000' }
  },
})
// Another computer, one that can't tell which app is in front (Linux), with dictation from other
// apps on: no A Style for Each App there; and where Back Up & Move brings it all.
const other = await startKit('dictation-styles-linux', { config: { dictation: { background: true } }, env: { BRIDGE_MACHINE: JSON.stringify({ platform: 'linux' }) } })
const llamaLog = () => { try { return fs.readFileSync(path.join(kit.dir, 'llama.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const chats = () => llamaLog().filter((x) => x.chat)
const asked = (re) => chats().filter((x) => re.test(x.user || ''))
const tidy = async (text, app, bundle) => {
  const r = await fetch(`${kit.url}/api/dictation/tidy`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, app, bundle }) })
  return { status: r.status, j: await r.json().catch(() => ({})) }
}
const SNIPS = [{ say: 'my address', text: '221B Baker Street, London NW1 6XE' }, { say: 'my calendar link', text: 'https://cal.example.com/dana' }]
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
try {
  for (const k of [kit, other]) await k.api('/setup', { name: 'Tester' })

  // ---------- The server ----------
  let r = await tidy('git status', 'Terminal', 'com.apple.Terminal')
  ok(r.status === 200 && r.j.exact === true && r.j.text === 'git status' && !asked(/git status/).length, 'Terminal (Exact): answered as it came, and no model asked', r)
  r = await tidy('So you know we should we should ship it on Friday.', 'Slack', 'com.tinyspeck.slackmacgap')
  let sys = chats().at(-1)?.system || ''
  ok(r.status === 200 && r.j.style === 'casual' && r.j.text === 'So we should ship it on Friday.' && sys.includes(`It's going into Slack. ${STYLE_LINES.casual}`), 'Slack (Casual): the model is told it\'s a chat message going into Slack', { r, sys: sys.slice(-300) })
  r = await tidy('So you know we should we should ship it on Friday.', 'Mail', 'com.apple.mail')
  sys = chats().at(-1)?.system || ''
  ok(r.status === 200 && r.j.style === 'formal' && sys.includes(`It's going into Mail. ${STYLE_LINES.formal}`), 'Mail (Formal): told to write it in full sentences, going into Mail', sys.slice(-300))
  r = await tidy('So you know we should we should ship it on Friday.', 'TextEdit', 'com.apple.TextEdit')
  sys = chats().at(-1)?.system || ''
  ok(r.status === 200 && !r.j.style && !/It's going into/.test(sys), 'TextEdit (no style): tidied as before, nothing added to what the model is told', sys.slice(-200))
  await kit.api('/settings', { dictation: { apps: [{ id: 'terminal', style: 'casual' }, { id: 'slack', style: 'exact' }] } }, 'PATCH')
  r = await tidy('So you know we ship it.', 'Terminal', 'com.apple.Terminal')
  const r2 = await tidy('so you know we ship it', 'Slack', 'com.tinyspeck.slackmacgap')
  ok(r.j.style === 'casual' && /It's going into Terminal\. This is a chat message/.test(chats().at(-1)?.system || '') && r2.j.exact === true && r2.j.text === 'so you know we ship it', 'yours over the defaults: Terminal set to Casual is tidied as a chat, Slack set to Exact isn\'t given to a model', { r, r2 })
  await kit.api('/settings', { dictation: { apps: null, styles: false } }, 'PATCH')
  const n0 = chats().length
  r = await tidy('So you know we ship it on Friday.', 'Terminal', 'com.apple.Terminal')
  ok(r.status === 200 && !r.j.exact && !r.j.style && chats().length === n0 + 1 && !/It's going into/.test(chats().at(-1)?.system || ''), 'A Style for Each App off: Terminal tidied as before, like any app', r)
  await kit.api('/settings', { dictation: { styles: null } }, 'PATCH')

  // The apps you dictated into lately, and where the app in front can't be told, none of it.
  for (const [name, bundle] of [['TextEdit', 'com.apple.TextEdit'], ['Slack', 'com.tinyspeck.slackmacgap'], ['TextEdit', 'com.apple.TextEdit'], ['Notes', 'com.apple.Notes']]) await kit.api('/dictations', { text: `Said in ${name}.`, how: 'pasted', app: { name, bundle } })
  let apps = await kit.api('/dictation/apps')
  ok(apps.can === IS_MAC && apps.defaults?.length === DEFAULT_APPS.length && JSON.stringify(apps.recent.map((x) => x.bundle)) === JSON.stringify(['com.apple.Notes', 'com.apple.TextEdit', 'com.tinyspeck.slackmacgap']), `the apps you dictated into lately, the latest first, each once; ${IS_MAC ? 'a Mac can tell which app is in front' : 'this computer can\'t tell which app is in front'}`, apps)
  apps = await other.api('/dictation/apps')
  ok(apps.can === false && Array.isArray(apps.recent), 'a computer that can\'t tell which app is in front (Linux): can is false', apps)
  // The words Bridge AI gets wrong: meeting memory's names with how each is misheard.
  await kit.api('/meetings/memory', { term: 'Northwind', heard: ['north wind'], note: 'the customer' })
  await kit.api('/meetings/memory', { term: 'Fabrikam', note: 'a supplier' })
  await kit.api('/dictation/remember', { term: 'Priya', heard: 'pria' })
  let fixes = (await kit.api('/dictation/fixes')).words
  ok(fixes.some((w) => w.term === 'Priya' && w.heard.includes('pria') && w.you && w.only) && fixes.some((w) => w.term === 'Northwind' && w.heard.includes('north wind') && !w.only) && !fixes.some((w) => w.term === 'Fabrikam'), 'the words it gets wrong: from meeting memory, each with how it\'s misheard (one only put right, one Memory knows more about); a name never misheard isn\'t one', fixes)

  // ---------- The dictation window, the desktop app simulated ----------
  const STATUS = { mode: 'hold', via: 'bridgekeys', key: 'Alt+Space', active: true, background: true, paste: { can: true, via: 'bridgekeys', asks: 'accessibility', allowed: true }, edit: { can: false } }
  const said = []
  const asApp = async (c) => {
    await noServiceWorker(c)
    if (which === 'webkit') {
      await c.addInitScript(() => {
        const tone = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const dest = ac.createMediaStreamDestination(); o.connect(dest); o.start(); return dest.stream }
        Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: tone, configurable: true, writable: true })
      })
    }
    await c.route('**/api/transcribe', (route) => route.fulfill({ json: { text: said.shift() ?? 'hello there' } }))
    await c.route('**/api/voice', (route) => route.fulfill({ json: { ready: true, model: true, missing: [] } }))
    await c.addInitScript((s0) => {
      window.__hud = { pasted: [], copied: [], at: [] }
      window.bridgeApp = {
        platform: navigator.platform.startsWith('Mac') ? 'darwin' : 'linux', desktop: true,
        hudReady: async () => null, hudSize: () => {}, hudPhase: () => {}, hudHide: async () => {},
        hudCopy: async (x) => { window.__hud.copied.push(x) },
        dictateStatus: async () => s0, dictateConfigure: async () => s0,
        hudPaste: async (x) => { window.__hud.pasted.push(x); window.__hud.at.push(Date.now()); return { pasted: true, read: true, restored: true } },
        pasteAccess: async () => 'ok',
      }
    }, STATUS)
  }
  const press = (pg, type, extra = {}) => pg.evaluate(([tp, x]) => window.dispatchEvent(new CustomEvent('bridge-dictate-key', { detail: { type: tp, at: Date.now(), ...x } })), [type, extra])
  const talk = async (pg, words, app, bundle) => { said.push(words); await press(pg, 'down', { app, bundle }); await until(() => pg.locator('.dp-ok:enabled').count(), 5000, 50); await sleep(1300); await press(pg, 'up') }
  const pastedNow = (pg, n) => until(() => pg.evaluate((k) => window.__hud.pasted.length > k && window.__hud.pasted.at(-1), n), 12000, 50)
  const count = (pg) => pg.evaluate(() => window.__hud.pasted.length)
  const hudText = (pg) => pg.locator('.hud').innerText().catch(() => '')
  await kit.api('/settings', { dictation: { snippets: SNIPS } }, 'PATCH')
  {
    const { ctx, p, errors } = await page(b, `${kit.url}/?dictate=1`, { before: asApp })
    await p.waitForSelector('.hud', { timeout: 15000 })
    let n = 0
    const c0 = chats().length
    await talk(p, 'um list the files in this folder', 'Terminal', 'com.apple.Terminal')
    let got = await pastedNow(p, n++)
    ok(got === 'list the files in this folder' && chats().length === c0 && !!(await until(async () => /Pasted into Terminal/.test(await hudText(p)) && !/[Tt]idied/.test(await hudText(p)), 3000, 50)), 'Terminal: word for word ("um" out, no capital or full stop added), no model asked, "Pasted into Terminal"', { got, text: await hudText(p) })
    await talk(p, 'so you know we should we should ship it on Friday', 'Slack', 'com.tinyspeck.slackmacgap')
    got = await pastedNow(p, n++)
    ok(got === 'So we should ship it on Friday' && (chats().at(-1)?.system || '').includes(STYLE_LINES.casual), 'Slack: tidied as a chat message, with no full stop at the end', { got, sys: (chats().at(-1)?.system || '').slice(-200) })
    await talk(p, 'so you know we should we should ship it on Friday', 'Mail', 'com.apple.mail')
    got = await pastedNow(p, n++)
    ok(got === 'So we should ship it on Friday.' && (chats().at(-1)?.system || '').includes(STYLE_LINES.formal) && !!(await until(async () => /Tidied and pasted into Mail/.test(await hudText(p)), 3000, 50)), 'Mail: tidied in full sentences', { got, text: await hudText(p) })
    await talk(p, 'so you know we should we should ship it on Friday', 'TextEdit', 'com.apple.TextEdit')
    got = await pastedNow(p, n++)
    ok(got === 'So we should ship it on Friday.' && !/It's going into/.test(chats().at(-1)?.system || ''), 'TextEdit: tidied as before, no style', got)
    await sleep(500)
    await shot(p, `${tag}dictation-styles-window`)
    // Snippets: said on its own, the text as it is with no model; among other words, the model sees
    // only the phrase, and the text goes in after.
    const c1 = chats().length
    await talk(p, 'my address', 'Slack', 'com.tinyspeck.slackmacgap')
    got = await pastedNow(p, n++)
    ok(got === '221B Baker Street, London NW1 6XE' && chats().length === c1, 'a snippet said on its own (in Slack): its text, exactly, and no model asked', got)
    await talk(p, 'send it to my address please', 'Mail', 'com.apple.mail')
    got = await pastedNow(p, n++)
    const toModel = chats().at(-1)?.user || ''
    ok(got === 'Send it to 221B Baker Street, London NW1 6XE please.' && /my address/.test(toModel) && !/Baker/.test(chats().map((x) => `${x.user}${x.system}`).join(' ')), 'among other words (in Mail): tidied with only the phrase sent to the model, its text put in after (never given to a model)', { got, toModel })
    await talk(p, 'open my calendar link', 'Terminal', 'com.apple.Terminal')
    got = await pastedNow(p, n++)
    ok(got === 'open https://cal.example.com/dana', 'and word for word in Terminal', got)
    // Tidy what I say off: Casual's end and snippets all the same, with no model.
    await kit.api('/settings', { dictation: { tidy: false } }, 'PATCH')
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
    await until(async () => (await p.evaluate(() => fetch('/api/config').then((x) => x.json()))).dictation?.tidy === false, 3000, 100)
    await sleep(600)
    const c2 = chats().length
    await talk(p, 'see you there', 'Slack', 'com.tinyspeck.slackmacgap')
    got = await pastedNow(p, n++)
    await talk(p, 'here is my calendar link', 'Messages', 'com.apple.MobileSMS')
    const got2 = await pastedNow(p, n++)
    ok(got === 'See you there' && got2 === 'Here is https://cal.example.com/dana' && chats().length === c2, 'Tidy what I say off: Slack with no full stop at the end, a snippet typed, no model asked', { got, got2 })
    await kit.api('/settings', { dictation: { tidy: true, styles: false } }, 'PATCH')
    await until(async () => (await p.evaluate(() => fetch('/api/config').then((x) => x.json()))).dictation?.styles === false, 3000, 100)
    await sleep(600)
    await talk(p, 'um list the files in this folder', 'Terminal', 'com.apple.Terminal')
    got = await pastedNow(p, n++)
    ok(got === 'List the files in this folder.' && !/It's going into/.test(chats().at(-1)?.system || ''), 'A Style for Each App off: Terminal as before (a capital, a full stop, tidied like any app)', got)
    await kit.api('/settings', { dictation: { styles: null } }, 'PATCH')
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }
  // (Each page reads the settings as it opens: none of the above carries over.)
  await kit.api('/settings', { dictation: { snippets: null } }, 'PATCH')

  // ---------- Settings › Dictation ----------
  const openDictation = async (pg) => {
    await pg.waitForSelector('.rail-nav-btn, .tabbar button', { timeout: 30000 }).catch(() => {})
    await until(async () => {
      if (!(await pg.locator('.modal.settings').count())) await pg.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'dictation' } })))
      return (await pg.locator('.st-dict-words').count()) > 0
    }, 30000, 1000)
    await sleep(400)
  }
  const user = async (k = kit) => (await k.api('/settings')).effective?.dictation || {}
  {
    const { ctx, p, errors } = await page(b, kit.url, { before: asApp })
    await openDictation(p)
    const sec = p.locator('.st-dict-words')
    ok(!(await sec.evaluate((e) => !!e.closest('details.st-adv'))) && /Words and Snippets/.test(await sec.innerText()), 'Words and Snippets in the Dictation tab itself, not under Advanced')
    const rowsOf = () => sec.locator('.dw-row[data-kind]').evaluateAll((l) => l.map((e) => `${e.dataset.kind}:${e.querySelector('.dw-say').innerText}→${e.querySelector('.dw-write').innerText}`))
    ok(!!(await until(async () => (await rowsOf()).includes('word:pria→Priya') && (await rowsOf()).includes('word:north wind→Northwind'), 5000, 100)), 'the words Bridge AI gets wrong listed: Priya (put right from a dictation) and Northwind (in Memory)', await rowsOf())
    // A snippet added.
    await sec.locator('button', { hasText: 'Add a snippet' }).click()
    await sec.locator('input[aria-label="When I say"]').fill('my address')
    await sec.locator('textarea[aria-label="Type"]').fill('221B Baker Street\nLondon NW1 6XE')
    await sec.locator('button', { hasText: 'Add the snippet' }).click()
    ok(!!(await until(async () => JSON.stringify((await user()).snippets) === JSON.stringify([{ say: 'my address', text: '221B Baker Street\nLondon NW1 6XE' }]), 5000, 100)) && !!(await until(async () => (await rowsOf())[0] === 'snippet:“my address”→221B Baker Street London NW1 6XE', 3000, 100)), 'a snippet added: kept in the dictation settings, first in the list', { kept: (await user()).snippets, rows: await rowsOf() })
    // The same phrase again, and none: refused, saying why.
    await sec.locator('button', { hasText: 'Add a snippet' }).click()
    await sec.locator('input[aria-label="When I say"]').fill('My Address!')
    await sec.locator('textarea[aria-label="Type"]').fill('elsewhere')
    await sec.locator('button', { hasText: 'Add the snippet' }).click()
    ok(!!(await until(async () => /There's a snippet for "My Address!" already/.test(await sec.locator('[role=alert]').innerText().catch(() => '')), 3000, 100)), 'the same phrase again (another case, its punctuation): refused, saying so')
    await sec.locator('input[aria-label="When I say"]').fill('!')
    await sec.locator('button', { hasText: 'Add the snippet' }).click()
    ok(!!(await until(async () => /Say a phrase/.test(await sec.locator('[role=alert]').innerText().catch(() => '')), 3000, 100)) && (await user()).snippets.length === 1, 'no phrase: refused, nothing kept')
    await sec.locator('input[aria-label="When I say"]').fill('my calendar link')
    await sec.locator('textarea[aria-label="Type"]').fill('https://cal.example.com/dana')
    await sec.locator('button', { hasText: 'Add the snippet' }).click()
    await until(async () => (await user()).snippets?.length === 2, 5000, 100)
    // Changed.
    await sec.locator('.dw-row[data-say="my address"] .dw-edit').click()
    await sec.locator('textarea[aria-label="Type"]').fill('10 Downing Street')
    await sec.locator('button', { hasText: /^Save$/ }).click()
    ok(!!(await until(async () => (await user()).snippets?.[0]?.text === '10 Downing Street' && (await user()).snippets.length === 2, 5000, 100)), 'changed in place', (await user()).snippets)
    // A word added: to Memory, as yours.
    await sec.locator('button', { hasText: 'Add a word' }).click()
    await sec.locator('input[aria-label="Heard as"]').fill('fabric am, fabricam')
    await sec.locator('input[aria-label="Written as"]').fill('Fabrikam')
    await sec.locator('button', { hasText: 'Add the word' }).click()
    ok(!!(await until(async () => (await rowsOf()).includes('word:fabric am, fabricam→Fabrikam'), 5000, 100)), 'a word added: listed as heard → written', await rowsOf())
    const mem = (await kit.api('/meetings/memory')).terms.find((x) => x.term === 'Fabrikam')
    ok(mem?.heard?.join('|') === 'fabric am|fabricam' && mem.note === 'a supplier' && mem.source === 'you', 'and it\'s in Memory, with its note kept (the same list "Fix a word" adds to, so meetings get it right too)', mem)
    const w = await kit.api('/dictation/words')
    ok(w.heard.some(([h, term]) => h === 'fabric am' && term === 'Fabrikam'), 'and dictation writes it that way from then on', w.heard)
    await sec.locator('.dw-row').first().scrollIntoViewIfNeeded()
    await shot(p, `${tag}dictation-styles-words`)
    // Taken out: a name only put right goes from Memory; one Memory knows more about loses only how it's misheard.
    await sec.locator('.dw-row[data-say="pria"] .dw-remove').click()
    await until(async () => !(await rowsOf()).some((x) => /Priya/.test(x)), 5000, 100)
    await sec.locator('.dw-row[data-say="north wind"] .dw-remove').click()
    const terms = async () => (await kit.api('/meetings/memory')).terms
    ok(!!(await until(async () => { const l = await terms(); return !l.some((x) => x.term === 'Priya') && l.find((x) => x.term === 'Northwind')?.heard.length === 0 && !(await rowsOf()).some((x) => /Priya|Northwind/.test(x)) }, 5000, 100)), 'taken out: Priya (only put right) gone from Memory; Northwind kept there with its note, without how it was misheard', (await terms()).map((x) => [x.term, x.heard]))
    await sec.locator('.dw-row[data-say="my calendar link"] .dw-remove').click()
    ok(!!(await until(async () => JSON.stringify((await user()).snippets) === JSON.stringify([{ say: 'my address', text: '10 Downing Street' }]), 5000, 100)), 'a snippet taken out')

    // A Style for Each App.
    const st = p.locator('.st-app-styles')
    if (IS_MAC) {
      await st.waitFor({ timeout: 5000 })
      const group = (s) => st.locator(`.das-group[data-style="${s}"] .das-app`).allInnerTexts()
      ok(JSON.stringify(await group('formal')) === JSON.stringify(['Mail', 'Outlook', 'Pages', 'Word']) && JSON.stringify(await group('casual')) === JSON.stringify(['Slack', 'Messages', 'WhatsApp', 'Discord', 'Teams']) && (await group('exact')).join('|') === 'Terminal|iTerm|VS Code|Xcode|Cursor|JetBrains IDEs|Other terminals and code editors' && !(await st.locator('.das-group[data-style="none"]').count()), 'the defaults, by style: Formal, Casual, Exact (word for word)', { formal: await group('formal'), casual: await group('casual'), exact: await group('exact') })
      await st.locator('.das-app[data-app="Slack"]').click()
      const ed = st.locator('.das-edit')
      await ed.locator('label', { hasText: 'Formal' }).click()
      ok(!!(await until(async () => JSON.stringify((await user()).apps) === JSON.stringify([{ id: 'slack', style: 'formal' }]), 5000, 100)) && !!(await until(async () => (await group('formal')).includes('Slack') && !(await group('casual')).includes('Slack'), 3000, 100)), 'Slack set to Formal: kept, and it moves to Formal, marked as yours', (await user()).apps)
      ok(/set by you; Casual by default/.test(await ed.innerText()), 'its editor says it\'s yours, and Casual by default', await ed.innerText())
      await shot(p, `${tag}dictation-styles-apps`)
      await ed.locator('button', { hasText: 'Back to the default' }).click()
      ok(!!(await until(async () => !(await user()).apps?.length && (await group('casual')).includes('Slack'), 5000, 100)), 'Back to the default: yours taken out, Slack Casual again')
      // Add an app you dictated into: not one with a default (Slack), each once.
      const pickApp = st.locator('select[aria-label="An app you dictated into"]')
      const offered = await pickApp.locator('option').allInnerTexts()
      ok(JSON.stringify(offered) === JSON.stringify(['Pick an app you dictated into…', 'TextEdit', 'Notes']), 'Add an app: the apps you dictated into lately that have no style yet, the latest first (not Slack, Mail, Terminal or Messages, which have theirs)', offered)
      await pickApp.selectOption('com.apple.TextEdit')
      await st.locator('select[aria-label="Its style"]').selectOption('casual')
      await st.locator('.das-add button', { hasText: 'Add' }).click()
      ok(!!(await until(async () => JSON.stringify((await user()).apps) === JSON.stringify([{ bundle: 'com.apple.TextEdit', name: 'TextEdit', style: 'casual' }]) && (await group('casual')).includes('TextEdit'), 5000, 100)) && JSON.stringify(await pickApp.locator('option').allInnerTexts()) === JSON.stringify(['Pick an app you dictated into…', 'Notes']), 'TextEdit added as Casual: kept by its bundle ID, shown under Casual, and no longer offered', (await user()).apps)
      await st.locator('.das-app[data-app="TextEdit"]').click()
      await st.locator('.das-edit button', { hasText: 'Remove' }).click()
      ok(!!(await until(async () => !(await user()).apps?.length && !(await group('casual')).includes('TextEdit'), 5000, 100)), 'and removed')
      // Turned off.
      await st.locator('.st-check input[type=checkbox]').click()
      ok(!!(await until(async () => (await user()).styles === false && !(await st.locator('.das-groups').count()), 5000, 100)), 'turned off: kept, and the list put away')
      await st.locator('.st-check input[type=checkbox]').click()
      await until(async () => (await user()).styles === true, 5000, 100)
    } else {
      ok(!(await st.count()), 'on a computer that can\'t tell which app is in front: no A Style for Each App')
    }
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }
  // Light and dark, with something in each list.
  await kit.api('/settings', { dictation: { snippets: SNIPS, apps: [{ id: 'slack', style: 'formal' }, { bundle: 'com.apple.TextEdit', name: 'TextEdit', style: 'exact' }] } }, 'PATCH')
  await kit.api('/meetings/memory', { term: 'Priya', heard: ['pria', 'preeya'] })
  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await page(b, kit.url, { before: asApp, mode, theme: mode === 'dark' ? 'midnight' : 'sky' })
    await openDictation(p)
    await p.locator('.st-dict-words').scrollIntoViewIfNeeded()
    await sleep(300)
    await shot(p, `${tag}dictation-styles-settings-${mode}`)
    const contrast = await p.locator('.st-dict-words .dw-row').first().evaluate((e) => { const c = getComputedStyle(e.querySelector('.dw-write')).color; const bg = getComputedStyle(e.closest('.dw-list')).backgroundColor; return { c, bg } })
    ok(contrast.c !== contrast.bg, `${mode}: the words readable on the list`, contrast)
    ok(!errors.length, `${mode}: no page errors`, errors)
    await ctx.close()
  }
  // Dictation from other apps off: A Style for Each App greyed, with Turn On; dictation off: both.
  if (IS_MAC) {
    await kit.api('/settings', { dictation: { background: false } }, 'PATCH')
    const { ctx, p } = await page(b, kit.url, { before: asApp })
    await openDictation(p)
    const greyed = p.locator('.st-app-styles .st-needs')
    ok(!!(await until(() => greyed.isVisible(), 5000, 100)) && /Needs dictation from other apps on/.test(await greyed.innerText()) && await greyed.locator('button', { hasText: 'Turn On' }).count() === 1, 'dictation from other apps off: A Style for Each App greyed, with Turn On', await greyed.innerText().catch(() => ''))
    await greyed.locator('button', { hasText: 'Turn On' }).click()
    ok(!!(await until(async () => (await user()).background === true, 5000, 100)), 'Turn On turns it on')
    await ctx.close()
  }
  // From Meetings' Names and terms, the way to the list.
  {
    const { ctx, p } = await page(b, kit.url, { before: asApp })
    await p.waitForSelector('.rail-nav-btn', { timeout: 30000 }).catch(() => {})
    await until(async () => { if (!(await p.locator('.modal.settings').count())) await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'meetings' } }))); return (await p.locator('[data-setting="names-terms"]').count()) > 0 }, 30000, 1000)
    await p.locator('[data-setting="names-terms"] button[data-open="dictation-words"]').click()
    ok(!!(await until(async () => (await p.locator('.st-tabs [role="tab"][aria-selected="true"]').innerText().catch(() => '')) === 'Dictation' && await p.locator('.st-dict-words').isVisible(), 8000, 100)), 'Meetings › Names and terms: Words and Snippets opens the list in the Dictation tab')
    await ctx.close()
  }
  // Where the app in front can't be told (Linux): Words and Snippets, no A Style for Each App.
  {
    const { ctx, p } = await page(b, other.url, { before: asApp })
    await openDictation(p)
    ok(await p.locator('.st-dict-words').isVisible() && !(await p.locator('.st-app-styles').count()), 'a computer that can\'t tell which app is in front: Words and Snippets, and no A Style for Each App')
    await ctx.close()
  }

  // ---------- On a phone ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true, before: noServiceWorker })
    await p.setViewportSize({ width: 375, height: 812 })
    await openDictation(p)
    const sec = p.locator('.modal.settings .st-dict-words')
    await sec.scrollIntoViewIfNeeded()
    let f = await phoneFaults(p, '.modal.settings .st-scroll')
    const mineSmall = (l) => (l || []).filter((x) => /<\w+\.(dw|das)-|Add a word|Add a snippet|Add the snippet|Cancel|Back to the default|Done|Write for the app/.test(x))
    ok(!f.wider && !f.past && !f.sideways && !f.cut && !mineSmall(f.small).length, 'phone: Words and Snippets and A Style for Each App, nothing wider than the screen or cut off, every target of theirs 40 px', f)
    await sec.locator('button', { hasText: 'Add a snippet' }).click()
    f = await phoneFaults(p, '.modal.settings .st-scroll')
    ok(!(f.zooms || []).length && !mineSmall(f.small).length, 'phone: its fields at 16 px (no zoom as they\'re tapped), its buttons 40 px', f)
    // (Its words the size of its fields, so they don't stand out from them, as Home's filters.)
    const formSizes = await sec.locator('.dw-form').evaluate((el) => ({ fields: [...el.querySelectorAll('input, textarea')].map((e) => getComputedStyle(e).fontSize), words: [...el.querySelectorAll('.dw-field > span, .btn')].map((e) => getComputedStyle(e).fontSize) }))
    ok(formSizes.fields.length === 2 && [...formSizes.fields, ...formSizes.words].every((x) => x === '16px'), 'phone (375 px): the form\'s fields at 16 px, and its words and buttons the same size as them', formSizes)
    await sec.locator('input[aria-label="When I say"]').fill('my phone')
    await sec.locator('textarea[aria-label="Type"]').fill('+44 7700 900123')
    await sec.locator('button', { hasText: 'Add the snippet' }).click()
    ok(!!(await until(async () => (await user()).snippets?.some((x) => x.say === 'my phone' && x.text === '+44 7700 900123'), 5000, 100)), 'phone: a snippet added from the phone, kept on the computer', (await user()).snippets)
    if (IS_MAC) {
      const st = p.locator('.modal.settings .st-app-styles')
      await st.locator('.das-app[data-app="Discord"]').click()
      await st.locator('.das-edit label', { hasText: 'Exact' }).click()
      ok(!!(await until(async () => (await user()).apps?.some((x) => x.id === 'discord' && x.style === 'exact'), 5000, 100)), 'phone: Discord set to Exact from the phone', (await user()).apps)
      await st.scrollIntoViewIfNeeded()
      f = await phoneFaults(p, '.modal.settings .st-scroll')
      ok(!f.wider && !f.past && !f.cut && !mineSmall(f.small).length && !(f.small || []).some((x) => /^(Formal|Casual|Exact|No style) /.test(x)), 'phone: its editor fits, every target 40 px', f)
      // Add an app's menus: each a 16 px select (no zoom as it's tapped) with its own words hidden, and
      // what's picked shown over it at the size of the rows around it (.pick-face), a whole 40 px
      // target inside its row.
      const add = st.locator('.das-add')
      await add.scrollIntoViewIfNeeded()
      const look = () => add.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const px = (e) => parseFloat(getComputedStyle(e).fontSize)
        const sel = [...el.querySelectorAll('select')].map((e) => {
          const r = e.getBoundingClientRect()
          const face = e.parentElement.querySelector(':scope > .pick-face')
          const f = face?.getBoundingClientRect()
          const arrow = e.parentElement.querySelector(':scope > .das-pick-arrow')
          const a = arrow?.getBoundingClientRect()
          return { arrow: !!a && getComputedStyle(arrow).display !== 'none' && a.width > 0 && a.left >= r.left && a.right <= r.right, size: px(e), hidden: getComputedStyle(e).color === 'rgba(0, 0, 0, 0)', face: face && getComputedStyle(face).display !== 'none' ? { size: px(face), text: face.innerText, inside: f.left >= r.left && f.right <= r.right && f.top >= r.top && f.bottom <= r.bottom } : null, h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right) }
        })
        const around = [el.querySelector(':scope > span'), ...document.querySelectorAll('.st-app-styles .das-style b, .st-app-styles .das-edit .st-choices label, .st-dict-words .dw-row')].filter(Boolean).map(px)
        return { left: Math.round(box.left), right: Math.round(box.right), sel, around: [...new Set(around)] }
      })
      let row = await look()
      ok(row.sel.length === 2 && row.sel.every((x) => x.size >= 16 && x.hidden && x.face?.inside && x.arrow) && row.around.length === 1 && row.sel.every((x) => x.face.size === row.around[0]), 'phone (375 px): Add an app\'s two menus 16 px selects (no zoom as they\'re tapped), what\'s picked shown over each at the size of the rows around them, with its arrow', row)
      ok(row.sel.every((x) => x.h >= 40 && x.h <= 44 && x.left >= row.left - 1 && x.right <= row.right + 1), 'phone (375 px): each a whole 40 px target, inside its row', row)
      await add.locator('select[aria-label="An app you dictated into"]').selectOption({ label: 'Notes' })
      await add.locator('select[aria-label="Its style"]').selectOption('exact')
      row = await look()
      ok(row.sel[0].face?.text === 'Notes' && row.sel[1].face?.text === 'Exact', 'phone: what\'s shown over each is what\'s picked', row.sel.map((x) => x.face?.text))
      await shot(p, `${tag}dictation-styles-phone-add`)
    }
    await sleep(300)
    await shot(p, `${tag}dictation-styles-phone`)
    ok(!errors.length, 'phone: no page errors', errors)
    await ctx.close()
  }

  // ---------- Back Up & Move ----------
  {
    const PASS = 'correct horse battery'
    const before = await user()
    const file = await kit.api('/backup/file', { passphrase: PASS })
    const o = await other.api('/backup/open', { file: JSON.stringify(file), passphrase: PASS })
    const words = (await kit.api('/dictation/fixes')).words.length
    ok(o.plan.settings.keys.includes('dictation') && o.plan.settings.changes.includes('dictation') && o.plan.settings.words === words && o.plan.settings.newWords === words && words >= 2, 'a backup holds the dictation settings (its snippets and styles) and the words Bridge AI gets wrong, said in what comes', o.plan.settings)
    const r = await other.api('/backup/apply', { id: o.id, parts: { bots: false, connections: false, chief: false, routines: false, mcp: false, settings: true } })
    const there = await user(other)
    ok(r.words === words && JSON.stringify(there.snippets) === JSON.stringify(before.snippets) && JSON.stringify(there.apps) === JSON.stringify(before.apps), 'applied on the other computer: the same snippets and styles there', { r: r.words, there })
    const fx = (await other.api('/dictation/fixes')).words
    ok(fx.some((x) => x.term === 'Priya' && x.heard.includes('preeya') && x.you) && fx.some((x) => x.term === 'Fabrikam' && x.heard.includes('fabricam')), 'and the words it gets wrong, in Memory there, as yours', fx)
    const again = await other.api('/backup/open', { file: JSON.stringify(file), passphrase: PASS })
    ok(again.plan.settings.newWords === 0, 'opened again there: none of its words new', again.plan.settings)
    await other.api('/backup/discard', { id: again.id }).catch(() => {})
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
  other.stop()
  files.close()
}
process.exit(done().fail ? 1 : 0)
