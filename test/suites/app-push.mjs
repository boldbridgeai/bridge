// Notifications in the phone apps, from Bridge AI's page (src/pwa.js, Settings › Notifications,
// relay/web/shell.js), in the browser named by BRIDGE_TEST_BROWSER: paired through a real relay with a
// real Bridge AI, the app's own part stood in for as push/README.md has it. Turned on in Settings, the
// computer has the phone's address, as that paired phone's; a test goes to it; Off takes it back. Not
// allowed on the phone: how to allow them. Removed on the computer: off on the phone too, and the app
// told; the list of devices in Settings and the line for this one always agree. A new address (Apple or Google gave the app
// another, or the service stopped taking the last) goes to the computer by itself as the app opens,
// instead of the last. An app from before this says to update. A tap opens Bridge AI at the agent
// that asks, open already or still opening, and never another site. On Android a button's answer goes
// through the page: typed into the agent once, and what came of it told to the app; pressed again, it
// types nothing and Bridge AI opens there. Nothing on
// its screen is wider than the phone or cut short. An agent that has finished is told once, when what
// it started is over too: five subagents ending one by one, a dev server left running, a question in
// the middle, Bridge AI started again meanwhile.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { checks, startKit, startRelay, until, browser, browserNotice, phoneSaw, phoneNotes, phoneFaults, shot, listening, sleep, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('app-push')
const e = crypto.createECDH('prime256v1'); e.generateKeys()
const KEYS = { p256dh: e.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') }
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
const PIXEL = 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'

// The app's part, in Bridge AI's frame: what the phone has is kept in the page's storage (test-app), so
// a page opened again finds it as it was. before: an app from before it had notifications.
const appPart = ({ origin, kind, keys, before }) => {
  if (window === window.top || location.origin !== origin) return
  const KEY = 'test-app'
  const phone = () => JSON.parse(localStorage.getItem(KEY) || '{"permission":"default","says":"granted","on":[],"n":1,"asked":[]}')
  const keep = (p) => localStorage.setItem(KEY, JSON.stringify(p))
  const take = ({ id, do: what, key }) => {
    const p = phone()
    p.asked.push(what)
    if (what === 'on') { if (p.permission === 'default') p.permission = p.says; if (p.permission === 'granted' && !p.error) p.on = [key] }
    if (what === 'off') p.on = []
    if (what === 'renew' && p.on.length) p.n++
    keep(p)
    const on = p.on.includes(key) && p.permission === 'granted'
    const detail = { id, permission: p.permission, on, ...(on ? { subscription: { endpoint: `https://push.example.com/v1/send/${'a'.repeat(60)}-address-${p.n}`, keys, max: 2700 } } : {}), ...((what === 'on' || p.can === false) && p.error ? { error: p.error } : {}), ...(p.can === false ? { can: false } : {}) }
    setTimeout(() => window.dispatchEvent(new CustomEvent('bridge-push', { detail })), 30)
  }
  if (kind === 'ios') window.bridgeNative = { platform: 'ios', ...(before ? {} : { push: true }), post: (m) => { if (m.type === 'push') take(m) } }
  else window.bridgeAndroid = before ? {} : { push: (s) => take(JSON.parse(s)) }
}

const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const relay = await startRelay('app-push')
const pushed = path.join(TEST, '.out', 'kits', `app-push-${process.pid}.jsonl`)
fs.rmSync(pushed, { force: true })
const kit = await startKit('app-push', { config: { setupDone: true }, env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return { BRIDGE_TEST_PUSH: pushed, BRIDGE_COMPUTER_NAME: 'Studio' } } })
const sent = () => { try { return fs.readFileSync(pushed, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const answers = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-answers.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const devices = () => kit.api('/push/devices')

// A phone with the app, paired: { phone, f(): Bridge AI's frame, app(change): what the phone has }.
const pair = async (kind, { before = false, mode = 'light' } = {}) => {
  const had = new Set(((await kit.api('/relay')).devices || []).map((d) => d.id))
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, userAgent: kind === 'ios' ? IPHONE : PIXEL, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, colorScheme: mode })
  await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-ai-setup', JSON.stringify({ computer: 'asked' })) } catch { /* no storage */ } })
  await phoneNotes(ctx)
  await ctx.addInitScript(appPart, { origin: new URL(relay.url).origin, kind, keys: KEYS, before })
  const phone = await ctx.newPage()
  const errors = []
  phone.on('pageerror', (x) => { if (!browserNotice(x.message)) errors.push(x.message) })
  await phone.goto(`${relay.url}/#pair=${(await kit.api('/relay/pair', {})).pairing.code}`, { waitUntil: 'commit' })
  await phone.locator('#pair-go').click({ timeout: 15000 })
  // (The page around it has no app here, and offers an iPhone the Home Screen first.)
  if (kind === 'ios') await phone.locator('#skip').click({ timeout: 20000 })
  const f = () => phone.frames().find((x) => x !== phone.mainFrame() && x.url().startsWith(relay.url))
  const open = () => until(() => f()?.evaluate(() => fetch('/api/version').then((x) => x.ok)), 30000, 200)
  if (!await open()) ok(false, `a phone with the ${kind} app opens Bridge AI`, await phoneSaw(phone))
  const id = ((await kit.api('/relay')).devices || []).find((d) => !had.has(d.id))?.id
  const app = (change) => f().evaluate((c) => { const p = JSON.parse(localStorage.getItem('test-app') || '{"permission":"default","says":"granted","on":[],"n":1,"asked":[]}'); if (c) localStorage.setItem('test-app', JSON.stringify({ ...p, ...c })); return { ...p, ...c } }, change || null)
  const settings = async () => {
    await listening(f(), 'bridge-open-settings')
    await f().evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'notifications' } })))
    const sec = f().locator('[data-setting="this-device"]')
    await sec.waitFor({ timeout: 15000 })
    return sec
  }
  const again = async () => { await phone.reload({ waitUntil: 'commit' }); return open() }
  return { ctx, phone, f, id, app, settings, again, errors }
}
const has = (loc, text, ms = 10000) => until(async () => (await loc.innerText()).includes(text), ms, 100)

try {
  await kit.api('/setup', { name: 'Tester' })
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await kit.api('/agents/catalog')
  await until(async () => (await kit.api('/relay')).online, 20000)

  // ---------- The iPhone app ----------
  const i = await pair('ios')
  let sec = await i.settings()
  const turnOn = () => sec.locator('button', { hasText: 'Turn on notifications' })
  ok(!!(await until(() => turnOn().isEnabled(), 10000)) && !/Home Screen/.test(await sec.innerText()), 'in the iPhone app, Settings offers to turn them on, with nothing about the Home Screen', await sec.innerText())
  await i.app({ says: 'denied' })
  await turnOn().click()
  ok(!!(await has(sec, 'Open Settings › Notifications › Bridge AI')) && !(await devices()).length, 'not allowed on the phone: it says where to allow them, and the computer has nothing', await sec.innerText())
  await i.app({ permission: 'granted', error: 'Notifications aren\'t switched on for the app yet.' })
  await turnOn().click()
  ok(!!(await has(sec, 'aren\'t switched on for the app yet')) && !(await devices()).length, 'and what the app says went wrong is there to read', await sec.innerText())
  await i.app({ error: null })
  await turnOn().click()
  ok(!!(await has(sec, 'On for this device')), 'allowed, it\'s on', await sec.innerText())
  const one = await devices()
  ok(one.length === 1 && one[0].label === 'iPhone (app)' && one[0].here === false, 'and the computer has it, as the iPhone\'s app', one)
  await shot(i.phone, `${tag}app-push-on`)
  const { small, ...faults } = await phoneFaults(i.f(), '.modal.settings') // (small: Settings' own buttons, everywhere)
  ok(!Object.keys(faults).length, 'nothing in it is wider than the phone or cut short', faults)
  await sec.locator('button', { hasText: 'Send a test' }).click()
  const test = await until(() => sent()[0], 8000, 100)
  ok(test?.to === 'iPhone (app)' && test.device === i.id && !!test.note.title, 'Send a test goes to it, as this paired phone', test)

  // Apple gave the app another token: its new address goes to the computer as the app opens.
  await i.app({ n: 2 })
  await i.again()
  const two = await until(async () => { const d = await devices(); return d.length === 1 && d[0].id !== one[0].id ? d : null }, 15000, 200)
  ok(!!two && two[0].addedAt === one[0].addedAt, 'a new address goes to the computer by itself as the app opens, instead of the last', await devices())

  await until(() => i.f().evaluate(() => Object.entries(localStorage).some(([k, v]) => k.startsWith('bridge-push:') && v.endsWith('-address-2'))), 8000, 50) // (noted on the phone)
  // The notification service stopped taking that address (its own key changed): the app makes another.
  {
    const file = path.join(kit.data, 'push.json')
    const d = JSON.parse(fs.readFileSync(file, 'utf8'))
    fs.writeFileSync(file, JSON.stringify({ ...d, devices: [], again: d.devices.map(({ id, device }) => ({ id, device })) }))
    await i.again()
    const next = await until(async () => { const l = await devices(); return l.length === 1 && l[0].id !== two?.[0]?.id ? l : null }, 15000, 200)
    ok(!!next && (await i.app()).asked.includes('renew') && !(await i.app()).asked.includes('off'), 'an address the notification service no longer takes is made again, by itself, as the app opens', { next, asked: (await i.app()).asked })
    await until(() => i.f().evaluate(() => Object.entries(localStorage).some(([k, v]) => k.startsWith('bridge-push:') && v.endsWith('-address-3'))), 8000, 50)
  }
  // Removed on the computer, with the app closed.
  await kit.api('/push/unsubscribe', { id: (await devices())[0]?.id })
  await i.again()
  sec = await i.settings()
  ok(!!(await until(() => turnOn().isEnabled(), 10000)) && (await i.app()).asked.includes('off') && !(await i.app()).on.length && !(await devices()).length, 'removed on the computer, it\'s off on the phone too, and the app forgets its keys', await i.app())
  // Removed there while Apple gave the app another token too: it doesn't come back by itself.
  await turnOn().click()
  await has(sec, 'On for this device')
  await kit.api('/push/unsubscribe', { id: (await devices())[0]?.id })
  await i.app({ n: 9 })
  await i.again()
  sec = await i.settings()
  ok(!!(await until(() => turnOn().isEnabled(), 10000)) && !(await devices()).length && !(await i.app()).on.length, 'nor with a new address: removed is removed, until it\'s turned on there again', await devices())
  await turnOn().click()
  await has(sec, 'On for this device')
  const row = i.f().locator('[data-setting="notify-devices"] li')
  ok(!!(await until(async () => (await row.count()) === 1 && /iPhone \(app\)/.test(await row.innerText()), 8000, 100)), 'turned on, it\'s in the list of devices below at once')
  await row.locator('button', { hasText: 'Remove' }).click()
  ok(!!(await until(() => turnOn().isEnabled(), 10000)) && !(await row.count()) && !(await devices()).length, 'and removed from that list, it\'s off above at once', await sec.innerText())
  await turnOn().click()
  await has(sec, 'On for this device')
  await sec.locator('button', { hasText: 'Turn off' }).click()
  ok(!!(await until(() => turnOn().isVisible(), 10000)) && !(await devices()).length && !(await i.app()).on.length, 'Turn off takes it off the computer and the app', await devices())

  // ---------- A tap ----------
  const dir = path.join(kit.home, 'code', 'shop'); fs.mkdirSync(dir, { recursive: true })
  const ask = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Release notes', newSpace: 'shop', prompt: 'ask npm run deploy' })
  await until(async () => (await kit.api('/needs-you')).items.some((x) => x.paneId === ask.paneId && x.qid), 30000, 300)
  const url = `/?agent=${encodeURIComponent(ask.paneId)}&ask=1&inbox=1`
  const at = async (p) => until(async () => /npm run deploy/.test(await p.f().evaluate(() => document.body.innerText)), 20000, 200)
  await i.again()
  await listening(i.f(), 'bridge-needs-you')
  for (const bad of ['https://example.com/', '//example.com/', 'javascript:document.title="x"', '/api/version', '/?a=1#x']) await i.phone.evaluate((u) => window.bridgeOpenLink(u), bad)
  await sleep(500)
  ok(new URL(i.phone.url()).origin === new URL(relay.url).origin && new URL(i.f().url()).pathname === '/' && await i.f().evaluate(() => document.title !== 'x'), 'an address that isn\'t Bridge AI\'s own page opens nothing', i.f().url())
  await i.phone.evaluate((u) => window.bridgeOpenLink(u), url)
  ok(!!(await at(i)), 'a tap on a notification opens Bridge AI at what the agent asks')
  await shot(i.phone, `${tag}app-push-tapped`)
  // As the app opens from it: the page is still loading when it's told.
  await i.phone.reload({ waitUntil: 'commit' })
  await until(() => i.phone.evaluate((u) => { if (typeof window.bridgeOpenLink !== 'function') return false; window.bridgeOpenLink(u); return true }, url).catch(() => false), 10000, 20)
  ok(!!(await until(() => i.f(), 20000, 100)) && !!(await at(i)), 'and with the app closed, as it opens')
  // The iPhone app says it once this page has loaded, which can be at any moment of Bridge AI's own
  // loading: sent to its address with the blank page still there, loading, and loaded with no agents yet.
  // (It opens in Settings, where it was last, so only the tap can bring the question up.)
  for (const [when, words] of [['blank', 'before Bridge AI has begun to load'], ['loading', 'while it loads'], ['complete', 'the moment it has loaded, before its agents have']]) {
    await i.settings()
    await i.phone.addInitScript(([w, u]) => {
      if (window.top !== window || sessionStorage.getItem('tap-tried') === w) return
      const look = () => {
        const f = document.getElementById('app')
        let now = null
        try { now = !f || f.hidden ? null : f.contentWindow.location.href === 'about:blank' ? 'blank' : f.contentDocument.readyState === 'complete' ? 'complete' : 'loading' } catch { /* not there yet */ }
        if (now === w && window.bridgeOpenLink) { sessionStorage.setItem('tap-tried', w); window.bridgeOpenLink(u) } else setTimeout(look, 0)
      }
      look()
    }, [when, url])
    await i.phone.reload({ waitUntil: 'commit' })
    const went = await at(i)
    const tried = await i.phone.evaluate(() => sessionStorage.getItem('tap-tried'))
    // (WebKit has no blank page to catch: it's at the address as soon as it's sent there.)
    if (when === 'blank' && which === 'webkit' && tried !== when) continue
    ok(!!went && tried === when, `and ${words}`, tried)
  }
  ok(!i.errors.length, 'with no errors on the page', i.errors)
  await i.ctx.close()

  // ---------- The Android app ----------
  const a = await pair('android', { mode: 'dark' })
  sec = await a.settings()
  await a.app({ says: 'denied' })
  await sec.locator('button', { hasText: 'Turn on notifications' }).click()
  ok(!!(await has(sec, 'Open its Settings › Apps › Bridge AI › Notifications')), 'on Android, not allowed: where to allow them there', await sec.innerText())
  await a.app({ permission: 'granted' })
  await sec.locator('button', { hasText: 'Turn on notifications' }).click()
  await has(sec, 'On for this device')
  ok((await devices()).map((d) => d.label).join() === 'Android (app)', 'allowed, it\'s on', await devices())
  await shot(a.phone, `${tag}app-push-dark`)
  const before = sent().length
  const next = await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Deploy', newSpace: 'shop2', prompt: 'ask npm run seed' })
  const note = await until(() => sent().slice(before).find((x) => x.device === a.id && x.note.kind === 'needs-you' && x.note.url.includes(encodeURIComponent(next.paneId))), 30000, 200)
  const no = note?.note.actions?.find((x) => x.title === 'No')
  ok(!!no?.token && no.safe === true && note.note.actions.find((x) => x.title === 'Yes')?.safe === undefined, 'an agent that asks is a notification on it, whose No is safe to press on a locked phone and whose Yes isn\'t', note)
  await a.phone.evaluate(() => { window.told = []; window.bridgeAndroid = { ...(window.bridgeAndroid || {}), noteAnswered: (s) => window.told.push(JSON.parse(s)) } })
  const told = (n) => until(() => a.phone.evaluate((k) => window.told[k - 1], n), 15000, 100)
  const was = answers().length
  await a.phone.evaluate(([t, u]) => window.bridgeAnswerNote('n1', t, u), [no?.token, note?.note.url])
  const first = await told(1)
  ok(first?.id === 'n1' && first.ok === true && !!(await until(() => answers().length === was + 1, 8000, 100)), 'its No, pressed on Android, is typed into the agent, and the app is told', { first, answers: answers() })
  await a.phone.evaluate(([t, u]) => window.bridgeAnswerNote('n2', t, u), [no?.token, note?.note.url])
  const second = await told(2)
  await sleep(1000)
  ok(second?.id === 'n2' && second.ok === false && answers().length === was + 1, 'pressed again, nothing is typed, and the app is told that too', { second, answers: answers() })
  ok(!a.errors.length, 'with no errors on the page there', a.errors)
  // Forgotten on the computer: its notifications go with it.
  await kit.api(`/relay/devices/${a.id}`, undefined, 'DELETE')
  ok(!!(await until(async () => !(await devices()).length, 8000, 200)), 'a phone removed on the computer gets no more', await devices())
  // One it still shows, answered after that: said at once, not after waiting for a computer that's there.
  await a.phone.locator('#pair-err', { hasText: 'removed' }).waitFor({ timeout: 8000 }).catch(() => {})
  await a.phone.evaluate(([t, u]) => window.bridgeAnswerNote('n3', t, u), [no?.token, note?.note.url])
  const third = await until(() => a.phone.evaluate(() => window.told[2]), 3000, 100)
  ok(third?.id === 'n3' && third.ok === false && third.why === 'unpaired' && answers().length === was + 1, 'nor can it answer one it still shows, and the app is told why', third)
  // The same with the app closed when it was removed: it learns that as it opens, and doesn't wait for a link.
  const c = await pair('android')
  await c.phone.close()
  await kit.api(`/relay/devices/${c.id}`, undefined, 'DELETE')
  // Pressed as soon as the page is there, as the app does, so before it hears it was removed.
  await c.ctx.addInitScript(([t, u]) => {
    if (window !== window.top) return
    window.told = []
    const wait = setInterval(() => {
      if (!window.bridgeAnswerNote) return
      clearInterval(wait)
      window.pressed = Date.now()
      window.bridgeAndroid = { ...(window.bridgeAndroid || {}), noteAnswered: (s) => window.told.push({ ...JSON.parse(s), ms: Date.now() - window.pressed }) }
      window.bridgeAnswerNote('n4', t, u)
    }, 1)
  }, [no?.token, note?.note.url])
  const back = await c.ctx.newPage()
  await back.goto(relay.url, { waitUntil: 'commit' })
  const fourth = await until(() => back.evaluate(() => window.told?.[0]).catch(() => null), 25000, 100)
  ok(fourth?.id === 'n4' && fourth.why === 'unpaired' && fourth.ms < 12000, 'removed while the app was closed, it says so as soon as it knows', { fourth, saw: await phoneSaw(back) })
  await a.ctx.close()

  // ---------- An app that can't have them ----------
  // (One built without the notification service's values, or a phone without Google's services.)
  const w = await pair('android')
  await w.app({ can: false, error: 'This version of the Bridge AI app can\'t get notifications yet. They come with an update.' })
  const why = await w.settings()
  ok(!!(await has(why, 'They come with an update')) && !(await why.locator('button', { hasText: 'Turn on notifications' }).count()), 'an app that can\'t have them says why, and doesn\'t offer them', await why.innerText())
  const [icon, words] = await Promise.all(['.st-note .icon', '.st-note .st-say'].map((x) => why.locator(x).first().boundingBox()))
  ok(icon && words && icon.x + icon.width <= words.x + 1 && icon.y < words.y + words.height && words.y < icon.y + icon.height, 'its words beside the icon, however long', { icon, words })
  await shot(w.phone, `${tag}app-push-cant`)
  await w.ctx.close()

  // ---------- An app from before ----------
  for (const kind of ['ios', 'android']) {
    const old = await pair(kind, { before: true })
    const s = await old.settings()
    ok(!!(await has(s, 'They come with its next update')) && !(await s.locator('button', { hasText: 'Turn on' }).count()), `an ${kind === 'ios' ? 'iPhone' : 'Android'} app from before says to update it`, await s.innerText())
    await old.ctx.close()
  }

  // ---------- Finished, once ----------
  // Agents that send subagents off, or leave a command running: one notification each, when all of it is
  // over; a question at once; and Bridge AI started again meanwhile.
  {
    const t = await pair('android')
    await t.settings()
    await t.app({ says: 'granted' })
    const on = t.f().locator('[data-setting="this-device"]')
    await on.locator('button', { hasText: 'Turn on notifications' }).click()
    await has(on, 'On for this device')
    const start = async (label, prompt) => (await kit.api('/agents/launch', { kind: 'claude', cwd: dir, label, newSpace: label, prompt })).paneId
    const of = (pane, kind) => sent().filter((x) => x.device === t.id && x.note.kind === kind && x.note.url.includes(encodeURIComponent(pane)))
    const agent = async (pane) => (await kit.api('/fleet')).agents.find((x) => x.paneId === pane)
    const review = async (pane) => (await kit.api('/needs-you')).items.some((x) => x.paneId === pane)
    // When each finish was told, and how many were still at work then.
    const seen = new Map()
    const watch = async (pane, ms) => {
      const end = Date.now() + ms, was = seen.get(pane) || { early: 0, most: 0, turns: new Set() }
      seen.set(pane, was)
      while (Date.now() < end) {
        const a = await agent(pane), n = of(pane, 'finished').length
        if (a) { was.turns.add(a.seq); if (a.still) { was.most = Math.max(was.most, a.still.agents); if (n || await review(pane)) was.early++ } }
        if (n) return n
        await sleep(400)
      }
      return 0
    }
    const [five, dev, asks, plain] = [await start('Five parts', 'busy 3 crew 4,8,12,16,20'), await start('Dev server', 'busy 3 leaves "npm run dev"'), await start('Seeding', 'busy 3 crew 5?,16'), await start('Plain', 'busy 3')]
    const all = await Promise.all([watch(five, 70000), watch(dev, 25000), watch(plain, 25000), until(() => of(asks, 'needs-you')[0], 30000, 200)])
    const early = of(asks, 'finished').length
    ok(all[1] === 1 && all[2] === 1, 'one that leaves a dev server running, and one that starts nothing: told as they stop', all.slice(0, 3))
    ok(!!all[3] && !early, 'one whose subagent\'s news makes it ask: that it needs you, at once, and not that it finished', { early, note: all[3]?.note })
    const s5 = seen.get(five)
    ok(all[0] === 1 && !s5.early && s5.most >= 4 && s5.turns.size >= 5, 'five subagents ending one by one, each waking it for a turn: nothing told, and nothing to review, until the last', { ...s5, turns: [...s5.turns] })
    await kit.api(`/panes/${encodeURIComponent(asks)}/input`, { steps: [{ text: '1' }] })
    const told = await watch(asks, 60000)
    // Bridge AI started again while one's subagent works on: its agents stay open in their terminals.
    await kit.api('/settings', { keepAgents: true }, 'PATCH')
    const mid = await start('Over a restart', 'busy 3 crew 30')
    await until(async () => (await agent(mid))?.still?.agents === 1, 25000, 300)
    await sleep(2000)
    await kit.restart(() => {}, { keep: true })
    const back = await until(async () => { const a = await agent(mid); return a?.still?.agents === 1 && a }, 25000, 300)
    const none = of(mid, 'finished').length
    const after = await watch(mid, 70000)
    ok(!!back && !none && after === 1, 'Bridge AI started again while its subagent works: at work still, then told that it finished', { back: back?.still, none, after })
    await sleep(14000) // (longer than it waits for a turn after the last one)
    const counts = [five, dev, asks, plain, mid].map((x) => of(x, 'finished').length)
    ok(told === 1 && counts.join() === '1,1,1,1,1', 'and each of them told once', counts)
    await kit.api('/settings', { keepAgents: false }, 'PATCH')
    await t.ctx.close()
  }
} finally {
  await b.close()
  await kit.stop()
  await relay.stop()
  fs.rmSync(pushed, { force: true })
}
done()
