// Who keeps a device. A program with this computer's key, or a browser tab, can pair a phone or link a
// computer, and that's all: Keep, Allow and a computer that's one of yours take the app's own window or
// a phone kept here already; on a server with no app, its own signed-in page. Until it's kept, a device
// does what a program here can and no more: no screen, no Computer Use, no answer to what's asked of you.
//   Before: a program paired a phone, kept it, and was you wherever Bridge AI asks for you; it could name
//   a kept phone of yours and take its place as this computer moved; and a computer it linked, or asked
//   a code for, counted as kept at once.
// And what asks you to: a phone kept here is offered Keep (a tab is told where, never a button that can't
// work), the terminal asks where there's no app, one that takes a name of yours is said to, and the code
// that pairs a device is told only to whoever asked for it.
//   Before: the refusal sent you to a phone that had no Keep; the terminal said nothing; two phones could
//   both be "Pocket"; and a program read the code asked for in the window, and paired first.
// Taking one off again is yours too: a device that's kept, a computer that's linked. One that's New goes
// whoever says so, and a phone can always take itself off.
// And your Bold Bridge account: signed out, a computer on Bridge AI's relay is reached by none of them, so
// where there's an app that's yours to do, as deleting the account always is, and as where it's kept.
//   Before: a program refused the one did the other; or it removed the devices first, then signed out.
// On a server with no app, all of these are one rule: once it's signed in or keeps a device, a phone it keeps
// or the code from its terminal, on its page or in bridge-ai; before that, nothing is asked.
//   Before: a program made itself the page's cookie, removed the phone, then signed out and moved the account.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, startRelay, startAccounts, checks, until, sleep, asPerson, rawFetch, ROOT, IS_WIN } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { K, json, text } from '../../relay/web/link.js'
import { placeOf } from '../../shared/appplaces.js'

const { ok, done } = checks('device-kept')
const relays = []
const kits = []
const links = []
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 3).join(' | ')}`) } }
const kitWith = async (name, { window = true, config = {}, env: also = {} } = {}) => {
  const rel = await startRelay(`kept-${name.toLowerCase()}`)
  relays.push(rel)
  const k = await startKit(`kept-${name.toLowerCase()}`, {
    window,
    config: { remoteScreen: { on: true }, ...config },
    env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name, BRIDGE_REMOTE_ICE: 'none', BRIDGE_TEST_SCREEN: 'fake', ...also } },
  })
  kits.push(k)
  await k.api('/setup', { name: 'Tester' })
  k.rel = rel
  return k
}
const tried = (p) => p.then((r) => ({ status: 200, r }), (e) => ({ status: e.status, code: e.j?.code || e.code, said: e.message }))
const devices = async (k) => (await k.api('/relay')).devices
const device = async (k, id) => (await devices(k)).find((d) => d.id === id) || null
const codeOf = async (k) => (await k.api('/relay/pair', {})).pairing.code
// A phone (or a computer: about) paired with a kit's code, listed there, not kept.
const pair = async (k, name, { about = { name }, code = null } = {}) => {
  let c = await linkAs(k.rel.url, { code: code || await codeOf(k), name, about })
  // (More than a dozen new ones in 10 seconds: it asks to wait, or doesn't answer.)
  if (c.refused?.why === 'busy' || c.unanswered) { await sleep(10500); c = await linkAs(k.rel.url, { code: code || await codeOf(k), name, about }) }
  links.push(c)
  if (!c.deviceId) return c
  await until(() => device(k, c.deviceId), 10000, 100)
  return c
}
const keep = (id) => `/relay/devices/${id}/keep`
// A server with no app: its page's cookie, as a program with the key gets one for itself (/api/browser-link).
const cookieOf = async (k) => (await rawFetch((await k.api('/browser-link', {})).url, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]
const codes = (k, what = '') => [...k.log().matchAll(/ in a terminal, to (.*)\.\nIf that's you, type this code there: (\w{4} \w{4})/g)].filter((m) => m[1].startsWith(what)).map((m) => m[2])
const withCookie = async (k, cookie, u, body, method = 'POST', pass = null) => {
  const r = await rawFetch(`${k.url}/api${u}`, { method, headers: { 'content-type': 'application/json', cookie, ...(pass ? { 'x-bridge-code': pass } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  return { status: r.status, json: await r.json().catch(() => null) }
}
// ...asked for, then again with the code its terminal shows for it.
const withCode = async (k, u, body, method) => {
  const cookie = await cookieOf(k)
  const asked = await withCookie(k, cookie, u, body, method)
  if (asked.json?.code !== 'terminalCode') return { asked, yes: asked }
  const { json } = await withCookie(k, cookie, '/terminal-code', { code: await until(() => codes(k, /^Only you can (.*?)\. Type the code/.exec(asked.json.error)?.[1]).at(-1), 5000, 50), ask: asked.json.ask })
  return { asked, yes: await withCookie(k, cookie, u, body, method, json?.pass) }
}
// The screen asked for by a phone: the first thing it's told.
const view = async (c) => {
  const id = 9001
  await c.send(K.WS_OPEN, id, { u: '/api/remote/view?source=screen:' })
  for (;;) {
    const r = await c.next(10000)
    if (r.id !== id) continue
    if (r.kind === K.WS_MSG && r.body[0] === 1) { const m = json(r.body.subarray(1)); c.send(K.WS_CLOSE, id, { c: 1000, r: '' }).catch(() => {}); return m }
    if (r.kind === K.WS_CLOSE || r.kind === K.ERR) return { closed: text(r.body) }
  }
}
const PERSON = /^(Keep|Allow) it in the Bridge AI app on \w+, or on a phone it already keeps\. Not from a browser tab, a program or an agent\.$/

try {
  const [studio, desk, home] = [await kitWith('Studio'), await kitWith('Desk'), await kitWith('Home', { window: false, env: { BRIDGE_TEST_TERMINAL: '1' } })]
  ok(!!(await until(async () => (await Promise.all(kits.map((k) => k.api('/relay')))).every((x) => x.online), 20000)), 'each is connected to its relay')
  const tab = asPerson(studio, { cookieOnly: true })
  let mine = null

  await part('Keep', async () => {
    const c = await pair(studio, 'Pocket')
    ok((await device(studio, c.deviceId))?.fresh === true, 'setup: a program pairs a phone: New, not kept', await device(studio, c.deviceId))
    const no = [await tried(studio.api(keep(c.deviceId), {})), await tried(tab(keep(c.deviceId), {}))]
    ok(no.every((r) => r.status === 403 && r.code === 'person' && PERSON.test(r.said)) && (await device(studio, c.deviceId))?.fresh === true, 'a program with the key can\'t keep it, nor a browser tab: refused, saying where you do, and it stays New', no)
    const other = await pair(studio, 'Second')
    const itself = await c.request('POST', `/api${keep(c.deviceId)}`, {})
    const byNew = await c.request('POST', `/api${keep(other.deviceId)}`, {})
    ok(itself.status === 403 && byNew.status === 403 && byNew.json?.code === 'keep' && /^Keep this phone in Bridge AI on Studio first/.test(byNew.json.error) && (await devices(studio)).filter((d) => d.fresh).length === 2, 'nor the phone itself, nor one not kept keeping another', [itself, byNew])
    await studio.you(keep(c.deviceId), {})
    ok(!(await device(studio, c.deviceId)).fresh, 'control: the app\'s own window keeps it')
    const byKept = await c.request('POST', `/api${keep(other.deviceId)}`, {})
    ok(byKept.status === 200 && !(await device(studio, other.deviceId)).fresh, 'control: a phone it keeps keeps another', byKept)
    mine = c
  })

  await part('a phone not kept', async () => {
    const c = await pair(studio, 'New Phone')
    const seen = await view(c)
    ok(seen?.t === 'error' && seen.code === 'device' && seen.why === 'Keep New Phone in Bridge AI on Studio first, where it says it paired.', 'it sees nothing of the screen, and is told to be kept first', seen)
    const use = await c.request('POST', '/api/screen-pilot/start', { prompt: 'Open Notes' })
    ok(use.status === 403 && /Keep New Phone in Bridge AI on Studio first/.test(use.json?.error || ''), 'nor does it use Computer Use, told the same', use)
    await studio.you('/remote/control-question', { open: true, since: Date.now() })
    const said = await c.request('POST', '/api/remote/control-answer', { on: true })
    ok(said.status === 403 && said.json?.code === 'keep', 'nor answer for you what the app asks of your phones', said)
    ok((await c.request('GET', '/api/fleet')).status === 200, 'control: what a program here can do, it can')
    await studio.you(keep(c.deviceId), {})
    const after = await view(c)
    ok(after && !(after.t === 'error' && after.code === 'device'), 'control: kept, it\'s let in to the screen', after)
  })

  await part('a code for a computer that moved', async () => {
    const key = () => JSON.parse(fs.readFileSync(path.join(studio.data, 'relay.json'), 'utf8')).devices.find((d) => d.id === mine.deviceId)?.key
    const was = key()
    const named = await fetch(`${studio.url}/api/relay/move`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-relay': mine.deviceId }, body: '{}' }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }))
    ok(named.status !== 200 && !named.json?.link, 'a program that only names a phone you kept gets no code to be it', named)
    const own = await mine.request('POST', '/api/relay/move', {})
    ok(own.status === 200 && /#pair=/.test(own.json?.link || '') && key() === was, 'control: the phone itself does', own)
    const c = await pair(studio, 'Passing')
    const code = /#pair=([^&]+)/.exec((await c.request('POST', '/api/relay/move', {})).json?.link || '')?.[1]
    // (Its code taken, and the phone removed before it says who it is.)
    const back = await linkAs(studio.rel.url, { code, name: 'Passing' })
    links.push(back)
    await c.request('DELETE', `/api/relay/devices/${c.deviceId}`)
    await until(async () => !(await device(studio, c.deviceId)), 5000, 100)
    await back.send?.(K.ABOUT, 0, { name: 'Passing' })
    await sleep(1000)
    ok(!!code && !!back.deviceId && !(await devices(studio)).some((d) => d.name === 'Passing'), 'and a phone removed meanwhile doesn\'t come back as one you kept with the code it had', { code: !!code, back: back.refused || back.unanswered || back.deviceId, devices: (await devices(studio)).map((d) => [d.name, d.fresh]) })
  })

  await part('a computer a program links', async () => {
    const got = async (inv, name) => { const c = await pair(studio, name, { about: { name, kind: 'computer' }, code: /#pair=([^&]+)/.exec(inv.link)[1] }); return device(studio, c.deviceId) }
    const byProgram = await got(await studio.api('/machines/invite', {}), 'Shed')
    ok(byProgram?.kind === 'computer' && byProgram.fresh === true, 'with a code a program asked for, the computer is New until you keep it', byProgram)
    const byYou = await got(await studio.you('/machines/invite', {}), 'Attic')
    ok(byYou?.kind === 'computer' && !byYou.fresh, 'control: with one the app\'s window asked for, it\'s one of yours', byYou)
    // It asks to link, and only you allow it.
    await desk.you('/machines/ask', { relay: studio.rel.url, name: 'Studio' })
    const ask = await until(async () => (await studio.api('/machines')).asks.find((a) => a.name === 'Desk'), 20000, 200)
    const no = [await tried(studio.api(`/machines/asks/${ask.id}`, { allow: true })), await tried(tab(`/machines/asks/${ask.id}`, { allow: true }))]
    ok(no.every((r) => r.status === 403 && r.code === 'person' && PERSON.test(r.said)) && !(await devices(studio)).some((d) => d.name === 'Desk'), 'one that asks to link isn\'t allowed by a program, nor in a browser tab: it still waits', no)
    ok((await tried(tab(`/machines/asks/${ask.id}`, { allow: false }))).status === 200, 'control: turned down from the tab')
  })

  await part('linked from here by a program', async () => {
    await studio.api('/machines', { link: (await home.api('/relay/pair', {})).pairing.link })
    const at = await until(async () => (await devices(studio)).find((d) => d.name === 'Home'), 30000, 200)
    const m = await until(async () => { const x = (await studio.api('/machines')).machines.find((y) => y.name === 'Home'); return x?.online && x.held ? x : null }, 10000, 200)
    ok(at?.fresh === true && m?.held === true, 'it\'s linked, and New here: it meets your other computers once you keep it', { at, m: m && { online: m.online, held: m.held } })
    ok((await studio.api('/machines')).newDevices.some((d) => d.id === at.id && d.machine), 'and the app says so, with Keep and Remove')
    await studio.you(keep(at.id), {})
    ok(!!(await until(async () => (await studio.api('/machines')).machines.find((y) => y.name === 'Home' && !y.held), 10000, 200)) && !(await device(studio, at.id)).fresh, 'control: kept, it\'s one of yours')
  })

  await part('where Keep is offered', async () => {
    const c = await pair(studio, 'Visitor')
    const other = await pair(studio, 'Caller')
    const of = async (r) => ({ may: r.mayKeep, sees: (r.newDevices || []).some((d) => d.id === c.deviceId) })
    const seen = {
      window: await of(await studio.you('/machines')), kept: await of((await mine.request('GET', '/api/machines')).json),
      tab: await of(await tab('/machines')), program: await of(await studio.api('/machines')), itself: await of((await c.request('GET', '/api/machines')).json),
    }
    ok(seen.window.may === true && seen.kept.may === true && Object.values(seen).every((x) => x.sees), 'the app\'s own window is offered Keep, and so is a phone it keeps', seen)
    ok(seen.tab.may === false && seen.program.may === false && seen.itself.may === false, 'a browser tab beside the app isn\'t, nor a program or a phone not kept: each is told where instead', seen)
    const views = [(await studio.you('/relay')).mayKeep, (await mine.request('GET', '/api/relay')).json.mayKeep, (await tab('/relay')).mayKeep, (await c.request('GET', '/api/relay')).json.mayKeep]
    ok(views.join() === 'true,true,false,false', 'and the same in Settings', views)
    const no = await other.request('DELETE', `/api/relay/devices/${c.deviceId}`)
    ok(no.status === 403 && !!(await device(studio, c.deviceId)), 'a phone not kept can\'t turn another away', no)
    const off = await mine.request('DELETE', `/api/relay/devices/${c.deviceId}`)
    ok(off.status === 200 && !(await device(studio, c.deviceId)), 'Remove, beside Keep on a phone you keep: turned away there too', { status: off.status })
    await mine.request('POST', `/api${keep(other.deviceId)}`, {})
    const kept = await mine.request('DELETE', `/api/relay/devices/${other.deviceId}`)
    ok(kept.status === 403 && !!(await device(studio, other.deviceId)), 'one that\'s kept is removed on the computer, as before', { status: kept.status })
  })

  await part('the code', async () => {
    const p = (await studio.you('/relay/pair', {})).pairing
    const has = (r) => JSON.stringify(r).includes(p.code)
    const news = await pair(home, 'Elsewhere')
    const others = {
      program: await studio.api('/relay'), tab: await tab('/relay'), kept: (await mine.request('GET', '/api/relay')).json, machines: await studio.api('/machines'),
      awake: await studio.api('/relay/awake', { on: true }), guessed: await studio.api('/relay?asked=x'), empty: await studio.api('/relay?asked='), list: await studio.api('/relay?asked[]=x'),
    }
    ok(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){4}$/.test(p.code) && Object.values(others).every((r) => !has(r)) && others.program.pairing === null, 'asked for in the app\'s window, it isn\'t told to a program, a tab, a phone or whoever guesses', Object.fromEntries(Object.entries(others).map(([k, r]) => [k, has(r)])))
    ok((await studio.you('/relay')).pairing?.code === p.code && has(await studio.you('/relay/awake', { on: true })), 'control: the window still shows it')
    // A program asks for one of its own, and pairs with it: the window shows neither.
    const q = (await studio.api('/relay/pair', {})).pairing
    const w = await studio.you('/relay')
    ok(!!q.code && q.code !== p.code && w.pairing?.code === p.code, 'one a program asked for isn\'t shown in the window as yours, nor ends the window\'s own', { same: w.pairing?.code === p.code, its: w.pairing?.code === q.code })
    ok((await studio.api(`/relay?asked=${q.asked}`)).pairing?.code === q.code && (await tab('/relay')).pairing === null, 'control: whoever asked for it is told, by the word that came with it')
    const c = await pair(studio, 'Quick', { code: q.code })
    const after = await studio.you('/relay')
    ok(after.paired === null && !!(await until(async () => (await studio.api(`/relay?asked=${q.asked}`)).paired?.name === 'Quick', 5000, 100)) && (await device(studio, c.deviceId))?.fresh, 'nor what that paired, as if yours had: it\'s New, as any', { paired: after.paired, theirs: (await studio.api(`/relay?asked=${q.asked}`)).paired, refused: c.refused || c.unanswered, device: await device(studio, c.deviceId) })
    // The window's still pairs yours, and each says who asked for its code.
    for (let i = 0; i < 8; i++) await studio.api('/relay/pair', {})
    await studio.api('/relay/pair', { stop: true })
    const yours = await pair(studio, 'Quick', { code: p.code })
    const by = async (from) => Object.fromEntries((await from).filter((d) => [c.deviceId, yours.deviceId].includes(d.id)).map((d) => [d.id === c.deviceId ? 'its' : 'yours', d.askedBy ?? null]))
    const said = { window: await by(studio.you('/relay').then((r) => r.devices)), notice: await by(studio.you('/machines').then((r) => r.newDevices)), it: await by(studio.api(`/relay?asked=${q.asked}`).then((r) => r.devices)) }
    ok(!!yours.deviceId && (await studio.you('/relay')).paired?.id === yours.deviceId && ['window', 'notice'].every((k) => said[k].its === 'program' && said[k].yours === 'window') && said.it.its === 'here', 'a program that asked for its own, nine times, and stopped them: the window\'s still pairs yours, and each new device says who asked for its code', { said, refused: yours.refused || yours.unanswered })
    await studio.restart()
    const kept = await by(studio.you('/machines').then((r) => r.newDevices))
    ok(kept.its === 'program' && kept.yours === 'window', 'after a restart too', kept)
    await until(async () => (await studio.api('/relay')).online, 20000)
    const t1 = (await tab('/relay/pair', {})).pairing
    ok((await tab(`/relay?asked=${t1.asked}`)).pairing?.code === t1.code && (await studio.api('/relay')).pairing === null, 'control: a tab shows the one it asked for')
    await tab('/relay/pair', { stop: true })
    news.close()
  })

  await part('a name one of yours has', async () => {
    const same = async (c) => { const m = (await studio.you('/machines')).newDevices.find((d) => d.id === c.deviceId); const s = (await studio.you('/relay')).devices.find((d) => d.id === c.deviceId); return [m?.same, s?.same] }
    const said = {}
    for (const name of ['Pocket', ' pocket ', 'Pock\u200bet', 'Ｐocket', 'Studio', 'Someone Else']) {
      const c = await pair(studio, name)
      said[name] = await same(c)
      await studio.you(`/relay/devices/${c.deviceId}`, undefined, 'DELETE')
    }
    ok([['Pocket'], [' pocket '], ['Pock\u200bet'], ['Ｐocket']].every(([n]) => said[n].join() === 'Pocket,Pocket') && said.Studio.join() === 'Studio,Studio', 'a new one called as one of yours, or as this computer, is said to be, however it\'s written', said)
    ok(said['Someone Else'].every((x) => x === null), 'control: a name of its own isn\'t', said['Someone Else'])
    // Taken after it paired: it says its name again.
    const c = await pair(studio, 'Lamp')
    const first = await same(c)
    links.push(await linkAs(studio.rel.url, { device: c.device, hostKey: c.hostKey, name: 'Lamp', about: { name: 'Pocket' } }))
    const then = await until(async () => { const s = await same(c); return s[0] ? s : null }, 5000, 100)
    ok(first[0] === null && then?.join() === 'Pocket,Pocket', 'and one that takes the name later', { first, then })
    await studio.you(`/relay/devices/${c.deviceId}`, undefined, 'DELETE')
  })

  // bridge-ai pair, in a terminal (node-pty) and not in one.
  const cliEnv = (k) => ({ ...process.env, HOME: k.home, BRIDGE_HOME: k.data, BRIDGE_PORT: String(k.port), BRIDGE_URL: k.url })
  const CLI = path.join(ROOT, 'scripts', 'cli.js')
  // bridge-ai in a terminal, answering what it asks, one after another: [what it asks, what's typed].
  const typed = async (k, args, answers) => {
    const pty = (await import('node-pty')).default
    const t = pty.spawn(process.execPath, [CLI, ...args], { cwd: k.dir, env: cliEnv(k), cols: 240, rows: 60 })
    let out = ''
    let ended = null
    t.onData((d) => { out += d })
    t.onExit((e) => { ended = e.exitCode })
    try {
      let from = 0
      for (const [q, a] of answers) {
        const at = await until(() => { const m = q.exec(out.slice(from)); return m && from + m.index + m[0].length }, 15000, 50)
        if (!at) break
        from = at
        t.write(`${typeof a === 'function' ? await a() : a}\r`)
      }
      await until(() => ended !== null, 15000, 50)
      return { out, ended }
    } finally { if (ended === null) t.kill() }
  }
  const inTerminal = async (k, name, answer, { first = null, code2 = false } = {}) => {
    const pty = (await import('node-pty')).default
    const t = pty.spawn(process.execPath, [CLI, 'pair'], { cwd: k.dir, env: cliEnv(k), cols: 200, rows: 60 })
    let out = ''
    let ended = null
    t.onData((d) => { out += d })
    t.onExit((e) => { ended = e.exitCode })
    try {
      const code = await until(() => /type the code: ([A-Z2-9-]{24})/.exec(out)?.[1], 20000, 100)
      if (first) { await pair(k, first); await until(() => new RegExp(`Is ${first} yours\\? Keep it\\? \\(y/N\\)`).test(out), 15000, 100); t.write('n\r') }
      const c = await pair(k, name, { code })
      if (answer) { await until(() => new RegExp(`Is ${name} yours\\? Keep it\\? \\(y/N\\)`).test(out), 15000, 100); t.write(`${answer}\r`) }
      if (code2) { await until(() => /Code: $/.test(out), 15000, 100); t.write(`${codes(k, `keep ${name}`).at(-1)}\r`) }
      await until(() => ended !== null, 15000, 100)
      return { c, out: out.slice(out.indexOf('Paired:')), ended }
    } finally { if (ended === null) t.kill() }
  }
  if (!IS_WIN) await part('the terminal, with no app here', async () => {
    const no = await inTerminal(home, 'Not Mine', 'n')
    ok(/Not Mine is New: until you keep it/.test(no.out) && /Not kept\. To keep it later: bridge-ai phones keep/.test(no.out) && no.ended === 0 && (await device(home, no.c.deviceId))?.fresh === true, 'bridge-ai pair says the phone is New and asks: No leaves it so, saying how to later', no.out.slice(0, 600))
    const yes = await inTerminal(home, 'Handy', 'y')
    ok(/Kept: Handy\./.test(yes.out) && yes.ended === 0 && !(await device(home, yes.c.deviceId)).fresh, 'Yes keeps it, there in the terminal', yes.out.slice(0, 600))
    ok(!codes(home).length && !/Code:/.test(yes.out), 'the first, on a computer signed in to no account: nothing more is asked', yes.out.slice(0, 600))
    // A program pairs one of its own, called as your phone might be, while the terminal waits for yours.
    const both = await inTerminal(home, 'My Phone', 'y', { first: 'iPhone', code2: true })
    ok(/Paired: iPhone\.\r?\nIt paired with a code that wasn't asked for here\. Keep it only if you did this\./.test(both.out) && !/Paired: My Phone\.\r?\nIt paired with a code/.test(both.out) && /Kept: My Phone\./.test(both.out) && (await devices(home)).find((d) => d.name === 'iPhone')?.fresh === true, 'one that pairs with another code while it waits: it says so, and goes on waiting for yours', both.out.slice(0, 900))
    const piped = spawnSync(process.execPath, [CLI, 'phones', 'keep', 'Not Mine'], { cwd: home.dir, env: cliEnv(home), encoding: 'utf8', timeout: 30000, input: 'y\n' })
    ok(/Keep it in a terminal, with bridge-ai phones keep/.test(piped.stdout) && (await device(home, no.c.deviceId))?.fresh === true, 'not in a terminal: nothing is kept, and it says where', piped.stdout + piped.stderr)
    const list = spawnSync(process.execPath, [CLI, 'phones'], { cwd: home.dir, env: cliEnv(home), encoding: 'utf8', timeout: 30000 }).stdout
    ok(/^Not Mine \(New\)/m.test(list) && /^Handy {2}/m.test(list), 'and bridge-ai phones says which are New', list)
    const beside = await inTerminal(studio, 'Side')
    ok(/Side is New: .* Keep it in the Bridge AI app on Studio, or on a phone it already keeps\./.test(beside.out) && !/Keep it\?/.test(beside.out) && (await device(studio, beside.c.deviceId))?.fresh === true, 'with the app here, it says where to keep it and doesn\'t ask', beside.out.slice(0, 600))
  })

  await part('a computer linked with one that has no app', async () => {
    const m = (await home.api('/machines')).machines.find((x) => x.name === 'Studio')
    const d = (await devices(home)).find((x) => x.name === 'Studio')
    const cookie = await cookieOf(home)
    if (d.fresh) await withCookie(home, cookie, keep(d.id), {})
    const no = [await withCookie(home, cookie, `/machines/${m.id}`, null, 'DELETE'), await withCookie(home, cookie, `/relay/devices/${d.id}`, null, 'DELETE')]
    const key = await tried(home.api(`/machines/${m.id}`, undefined, 'DELETE'))
    ok(no.every((r) => r.status === 403 && r.json?.code === 'terminalCode') && /^Only you can unlink Studio\. Type the code/.test(no[0].json.error) && key.status === 403 && key.code === 'person' && !!(await device(home, d.id)), 'unlinked, or taken off, by its page: only with the code from its terminal', { no, key })
  })

  await part('taking one off', async () => {
    const here = async (n) => (await studio.api('/machines')).machines.find((m) => m.name === n) || null
    const its = await here('Home')
    const no = []
    for (const as of [studio.api, tab]) for (const u of [`/relay/devices/${mine.deviceId}`, `/machines/${its.id}`]) no.push(await tried(as(u, undefined, 'DELETE')))
    ok(no.every((r) => r.status === 403 && r.code === 'person' && /in the Bridge AI app on Studio\b.* Not from a browser tab, a program or an agent\.$/.test(r.said || '')) && /only you can remove Pocket/.test(no[0].said) && /^Only you can unlink Home/.test(no[1].said) && !(await device(studio, mine.deviceId))?.fresh && !!(await here('Home')), 'a phone you keep, and a computer you linked: not by a program, nor in a browser tab, and it says where', no)
    ok(placeOf(`/api/relay/devices/${mine.deviceId}`) === 'machines' && placeOf(`/api/machines/${its.id}`) === 'machines', 'and a browser tab offers Open in Bridge AI, at your devices')
    // (A program that says it is that phone, going by its number: only the relay's own link can say so.)
    const as = async (u, method = 'DELETE', more = {}) => tried(fetch(`${studio.url}/api${u}`, { method, headers: { authorization: `Bearer ${studio.key}`, 'x-bridge-relay': mine.deviceId, ...more } }).then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok) throw Object.assign(new Error(j?.error || `HTTP ${r.status}`), { status: r.status, j }); return j }))
    const spoofed = [await as(`/relay/devices/${mine.deviceId}`), await as(`/relay/devices/${mine.deviceId}`, 'DELETE', { 'x-bridge-relay-proof': 'x'.repeat(43) })]
    const seen = await as('/relay', 'GET')
    ok(spoofed.every((r) => r.status === 403) && !!(await device(studio, mine.deviceId)) && seen.r?.here !== mine.deviceId, 'nor by a program that says it\'s Pocket itself, and nothing here takes it for Pocket', { spoofed, here: seen.r?.here })
    const left = await pair(studio, 'Nobody Knows')
    ok((await tried(studio.api(`/relay/devices/${left.deviceId}`, undefined, 'DELETE'))).status === 200 && !(await device(studio, left.deviceId)), 'control: one that\'s New goes, whoever says so')
    const itself = await pair(studio, 'Going')
    await studio.you(keep(itself.deviceId), {})
    ok((await itself.request('DELETE', `/api/relay/devices/${itself.deviceId}`)).status === 200 && !!(await until(async () => !(await device(studio, itself.deviceId)), 5000, 100)), 'control: a phone you keep still takes itself off')
    const [phone, linked] = [await tried(studio.you(`/relay/devices/${(await devices(studio)).find((d) => d.name === 'Second').id}`, undefined, 'DELETE')), await tried(studio.you(`/machines/${its.id}`, undefined, 'DELETE'))]
    ok(phone.status === 200 && linked.status === 200 && !(await devices(studio)).some((d) => d.name === 'Second') && !(await here('Home')), 'Remove in the app\'s own window: both', { phone, linked })
    if (IS_WIN) return
    const cli = (k, name) => { const r = spawnSync(process.execPath, [CLI, 'phones', 'remove', name], { cwd: k.dir, env: cliEnv(k), encoding: 'utf8', timeout: 30000, input: '' }); return { status: r.status, said: (r.stdout + r.stderr).trim() } }
    const beside = cli(studio, 'Pocket')
    ok(beside.status === 1 && /so remove Pocket in the Bridge AI app on Studio: Settings/.test(beside.said) && !!(await device(studio, mine.deviceId)), 'bridge-ai phones remove, with the app here: says where to do it', beside)
    const piped = cli(home, 'Handy')
    ok(piped.status === 1 && /so remove Handy by running this in a terminal yourself/.test(piped.said) && (await devices(home)).some((d) => d.name === 'Handy'), 'with no app and not in a terminal: the same', piped)
    const n = codes(home).length
    const t = await typed(home, ['phones', 'remove', 'Handy'], [[/Code: /, '0000 0000'], [/Code: /, () => codes(home).at(-1)]])
    ok(/Only you can remove Handy\. Type the code Bridge AI on Home shows in the terminal it runs in/.test(t.out) && /That isn't the code/.test(t.out) && /Removed Handy\./.test(t.out) && t.ended === 0 && codes(home).length === n + 1 && /is asked, on its page or with bridge-ai in a terminal, to remove Handy\./.test(home.log()) && !(await devices(home)).some((d) => d.name === 'Handy'), 'and in a terminal there: it asks for the code from Bridge AI\'s own terminal, once more for a wrong one, and removes it', t)
    const fresh = cli(home, 'Not Mine')
    ok(fresh.status === 0 && /^Removed Not Mine\./.test(fresh.said), 'control: one that\'s New, from anywhere', fresh)
  })

  await part('the relay itself', async () => {
    const was = (await studio.api('/relay')).url
    const tries = []
    for (const as of [studio.api, asPerson(studio, { cookieOnly: true })]) for (const [at, body] of [['deploy', { method: 'hosted' }], ['deploy', { method: 'token', token: 'cf-test-token-0000000000000000' }], ['forget', {}]]) tries.push(await tried(as(`/relay/${at}`, body)))
    ok(tries.every((r) => r.status === 403 && r.code === 'person' && /in the Bridge AI app on Studio\. Not from a browser tab, a program or an agent\.$/.test(r.said || '')) && (await studio.api('/relay')).url === was, 'a program or a browser tab can\'t change which relay Studio is on, or have it stop using it', tries)
    if (!IS_WIN) for (const args of [['relay', 'setup', '--token', 'cf-test-token-0000000000000000', '--yes'], ['relay', 'forget', '--yes']]) {
      const r = spawnSync(process.execPath, [CLI, ...args], { cwd: studio.dir, env: cliEnv(studio), encoding: 'utf8', timeout: 30000 })
      ok(r.status === 1 && /in the Bridge AI app on Studio: Settings/.test(r.stdout + r.stderr) && (await studio.api('/relay')).url === was, `bridge-ai ${args.slice(0, 2).join(' ')}: says where to do it`, r.stdout + r.stderr)
    }
    const forgot = await tried(asPerson(studio)('/relay/forget', {}))
    ok(forgot.status === 200 && !(await studio.api('/relay')).configured, 'the app\'s own window can', forgot)
  })

  await part('a server with no app', async () => {
    const c = await pair(home, 'Tablet')
    const no = await tried(home.api(keep(c.deviceId), {}))
    ok(no.status === 403 && no.code === 'person', 'a program with the key can\'t keep a phone there', no)
    const { asked, yes } = await withCode(home, keep(c.deviceId), {})
    ok(asked.json?.code === 'terminalCode' && /^Only you can keep Tablet\. Type the code Bridge AI on Home shows in the terminal it runs in, or do it on a phone paired with it\.$/.test(asked.json.error) && yes.status === 200 && !(await device(home, c.deviceId)).fresh, 'its own signed-in page can, with the code from its terminal once it keeps one: a phone kept is you there', { asked, yes })
  })

  // Started where nobody sees what it prints (a service): no code to show, so a phone it keeps, or a terminal.
  await part('a server with no app, and no terminal', async () => {
    const barn = await kitWith('Barn', { window: false, env: { BRIDGE_TEST_TERMINAL: '' } })
    await until(async () => (await barn.api('/relay')).online, 20000)
    const cookie = await cookieOf(barn)
    const [a, b] = [await pair(barn, 'First'), await pair(barn, 'Lost')]
    const first = await withCookie(barn, cookie, keep(a.deviceId), {})
    ok(first.status === 200 && !(await device(barn, a.deviceId)).fresh, 'signed in to no account and keeping no device, its page is asked for nothing', first)
    await a.request('POST', `/api${keep(b.deviceId)}`, {})
    const no = [await withCookie(barn, cookie, `/relay/devices/${b.deviceId}`, null, 'DELETE'), await withCookie(barn, cookie, '/relay/forget', {})]
    ok(no.every((r) => r.status === 403 && r.json?.code === 'person' && / it has no code to show: stop it and start it in a terminal \(bridge-ai start\), and it does\.$/.test(r.json.error)) && /so only you can remove Lost: .* or on a phone it keeps\./.test(no[0].json.error) && !/on a phone/.test(no[1].json.error) && (await devices(barn)).length === 2, 'its page can\'t remove a phone or stop the relay there: it says how to get a code', no)
    const off = await a.request('DELETE', `/api/relay/devices/${b.deviceId}`)
    ok(off.status === 200 && !(await device(barn, b.deviceId)), 'a phone it keeps removes another', { status: off.status })
    await a.request('DELETE', `/api/relay/devices/${a.deviceId}`)
    await until(async () => !(await devices(barn)).length, 5000, 100)
    const free = [await tried(barn.api('/settings', { account: { url: 'http://127.0.0.1:9' } }, 'PATCH')), await tried(barn.api('/relay/forget', {}))]
    ok(free.every((r) => r.status === 200) && !codes(barn).length, 'and with nothing kept again, none of it is asked about, as before', free)
  })

  await part('your account', async () => {
    const acc = await startAccounts('device-kept')
    try {
      const account = acc.accountConfig
      const [pier, dock] = [await kitWith('Pier', { config: { account } }), await kitWith('Dock', { window: false, config: { account }, env: { BRIDGE_TEST_TERMINAL: '1' } })]
      const email = 'sam@example.com'
      const signIn = async (as, email = 'sam@example.com') => { await as('/account/code', { email }); return as('/account/verify', { email, code: await acc.code(email) }) } // (5 an hour for one email)
      const signedIn = async (k) => (await k.api('/account')).signedIn
      const person = (r) => r.status === 403 && r.code === 'person' && /^Only you can .+: in the Bridge AI app on Pier, or on a phone it keeps\. Not from a browser tab, a program or an agent\.$/.test(r.said || '')
      await signIn(pier.api)
      const early = await tried(pier.api('/account/signout', {}))
      const del = await tried(pier.api('/account', { email }, 'DELETE'))
      ok(person(early) && person(del) && await signedIn(pier), 'no device kept: a program signs in, as it could, and with the app here it doesn\'t sign out, or delete the account', { early, del })
      await pier.you('/account/signout', {})
      const moved = await tried(pier.api('/settings', { account: { url: 'http://127.0.0.1:9' } }, 'PATCH'))
      ok(person(moved) && /change where your Bold Bridge account is kept/.test(moved.said) && !(await signedIn(pier)), 'nor, signed out, says where your account is kept', moved)
      await signIn(pier.api)
      const c = await pair(pier, 'Pocket')
      await pier.you(keep(c.deviceId), {})
      const { account: me, device: own } = await pier.api('/account')
      await acc.call('POST', '/v1/code', { email })
      const r = await acc.call('POST', '/v1/verify', { email, code: await acc.code(email), device: { name: 'Old laptop', kind: 'computer', os: 'mac' } })
      const old = (typeof r.json === 'function' ? await r.json() : r).device?.id
      await pier.api('/account?fresh=1')
      const at = [['/account/signout', {}], ['/account/followed', { keep: false }], [`/account/devices/${own.id}`, null, 'DELETE'], [`/account/devices/${old}`, null, 'DELETE'], ['/account/verify', { email: 'eve@example.com', code: '000000' }], ['/account/verify', { email, code: '000000', replace: old }], ['/account', { email }, 'DELETE'], ['/settings', { account: { url: 'http://127.0.0.1:9' } }, 'PATCH']]
      const no = []
      for (const as of [pier.api, asPerson(pier, { cookieOnly: true })]) for (const [u, body, m] of at) no.push([u, await tried(as(u, body || undefined, m))])
      ok(!!old && no.every(([, x]) => person(x)) && await signedIn(pier) && (await pier.api('/account')).devices.length === 2, 'a phone kept: a program or a browser tab can\'t sign out, turn down a sign-in from another computer, take a device off it, sign in as someone else, delete it, or send it elsewhere', no)
      // One of its own, linked by a program, signed in to your account from here: it could take this one off it.
      await pier.api('/machines', { link: (await dock.api('/relay/pair', {})).pairing.link })
      const there = await until(async () => { const x = (await pier.api('/machines')).machines.find((y) => y.name === 'Dock'); return x?.online && (await dock.api('/machines')).machines.some((y) => y.name === 'Pier') ? x : null }, 30000, 200)
      const hand = [await tried(pier.api('/account/others', { ids: [there.id] })), await tried(asPerson(pier, { cookieOnly: true })('/account/others', { ids: [there.id] }))]
      const mineToo = { offered: (await pier.you('/account/others')).others.length, handed: (await pier.you('/account/others', { ids: [there.id] })).results[0].ok }
      ok(hand.every(person) && !mineToo.offered && mineToo.handed === false && !(await signedIn(dock)), 'nor sign a computer it linked itself in to your account, which isn\'t offered to you either until you keep it', { hand, mineToo })
      await pier.you(keep((await until(async () => (await devices(pier)).find((d) => d.name === 'Dock'), 15000, 200)).id), {})
      const handed = await pier.you('/account/others', { ids: [there.id] })
      ok(handed.results[0].ok === true && await signedIn(dock), 'control: one you keep, from the app\'s own window', handed)
      await withCode(dock, '/account/signout', {})
      await pier.you(`/machines/${there.id}`, undefined, 'DELETE')
      const byPhone = await c.request('POST', '/api/account/signout', {})
      ok(byPhone.status === 200 && !(await signedIn(pier)), 'control: a phone it keeps can', byPhone)
      await signIn(pier.you)
      const byYou = await tried(pier.you(`/account/devices/${old}`, undefined, 'DELETE'))
      const out = await tried(pier.you('/account/signout', {}))
      ok(byYou.status === 200 && out.status === 200 && !(await signedIn(pier)), 'control: the app\'s own window can', { byYou, out })
      await signIn(pier.you)
      const gone = await tried(pier.you('/account', { email }, 'DELETE'))
      ok(gone.status === 200 && !(await signedIn(pier)) && (await acc.admin('GET', `/admin/accounts/${me.id}`)).code === 'none', 'and delete it', gone)

      const tablet = await pair(dock, 'Tablet')
      const page = asPerson(dock, { cookieOnly: true })
      await page(keep(tablet.deviceId), {})
      // (A program's own phone, kept with that cookie, would be you there: one more way to the same end.)
      const theirs = await pair(dock, 'Theirs')
      await signIn(page, 'dana@example.com')
      const n0 = codes(dock).length
      const prog = await tried(dock.api('/account/signout', {}))
      ok(prog.status === 403 && prog.code === 'person' && codes(dock).length === n0 && await signedIn(dock), 'where there\'s no app, a program can\'t, and no code is shown for it', prog)
      // Everything that cuts it off, by a program: with the key, and with the page's cookie it makes itself.
      // One of them done opens the way to the rest, so none is, whichever it tries first.
      const cookie = await cookieOf(dock)
      const own2 = (await dock.api('/account')).device
      const file = JSON.parse((await dock.api('/settings')).raw || '{}')
      const ways = [
        ['POST', '/account/signout', {}], ['POST', '/remote/devices', { id: tablet.deviceId, allowed: false }], ['POST', '/remote/sessions/none/end', { block: true }], ['POST', keep(theirs.deviceId), {}], ['DELETE', `/relay/devices/${tablet.deviceId}`], ['POST', '/relay/forget', {}], ['POST', '/relay/deploy', { method: 'hosted' }], ['POST', '/relay/deploy', { method: 'token', token: 'cf-test-token-0000000000000000' }],
        ['PATCH', '/settings', { account: { url: 'http://127.0.0.1:9' } }], ['PATCH', '/settings', { account: null }], ['PATCH', '/settings', { relay: { hostedUrl: 'http://127.0.0.1:9' } }], ['PUT', '/settings/raw', { text: JSON.stringify({ ...file, account: { ...account, url: 'http://127.0.0.1:9' } }) }],
        ['DELETE', `/account/devices/${own2.id}`], ['POST', '/account/followed', { keep: false }], ['POST', '/account/verify', { email: 'eve@example.com', code: '000000' }],
      ]
      const letIn = async () => (await dock.api('/remote')).access.devices.map((d) => [d.name, d.allowed])
      const state = async () => JSON.stringify([(await devices(dock)).map((d) => [d.name, !!d.fresh]), await letIn(), (await dock.api('/relay')).url, await signedIn(dock), JSON.parse(fs.readFileSync(path.join(dock.data, 'config.json'), 'utf8')).account])
      const was = await state()
      const byKey = []
      for (const [m, u, body] of ways) byKey.push([m, u, await tried(dock.api(u, body, m))])
      ok(byKey.every(([, , r]) => r.status === 403 && r.code === 'person') && codes(dock).length === n0 && await state() === was, 'signed in, with a phone kept: a program with the key does none of what cuts it off', byKey)
      const byCookie = []
      for (const [m, u, body] of ways) { const r = await withCookie(dock, cookie, u, body, m); byCookie.push([m, u, r.status, r.json?.code]) }
      ok(byCookie.every(([, , status, code]) => status === 403 && code === 'terminalCode') && await state() === was, 'nor with the page\'s cookie it makes itself: each wants the code from the terminal, and nothing changed', byCookie)
      // Asked for without end, by a program with that cookie: the same thing spelled each way an address may be,
      // devices there aren't, the very thing you ask for. Yours comes at once, and works.
      const shown0 = codes(dock).length
      for (let i = 0; i < 24; i++) for (const [u, m] of [[`/account/${'signout'.replace(/./g, (c, j) => ((i >> (j % 5)) & 1 ? c.toUpperCase() : c))}`, 'POST'], [`/account/devices/made-up-${i}`, 'DELETE'], [`/relay/devices/${tablet.deviceId}`, 'DELETE']]) await withCookie(dock, cookie, u, m === 'POST' ? {} : undefined, m)
      const t0 = Date.now()
      const lost = await withCookie(dock, cookie, `/relay/devices/${tablet.deviceId}`, undefined, 'DELETE')
      const typed = await withCookie(dock, cookie, '/terminal-code', { code: codes(dock, 'remove Tablet').at(-1), ask: lost.json?.ask })
      ok(lost.json?.code === 'terminalCode' && typed.status === 200 && !!typed.json?.pass && Date.now() - t0 < 3000 && codes(dock).length - shown0 <= 3, 'a program asking for codes without end keeps yours from nobody: it comes at once', { lost, typed: typed.status, shown: codes(dock).length - shown0 })
      // Which Devices May Connect there: out, and back in, by you, with the code each time.
      const may = async () => (await tablet.request('GET', '/api/fleet')).status
      const shut = [await withCode(dock, '/remote/devices', { id: tablet.deviceId, allowed: false }), await may()]
      const back0 = [await tried(dock.api('/remote/devices', { id: tablet.deviceId, allowed: true })), (await withCookie(dock, cookie, '/remote/devices', { id: tablet.deviceId, allowed: true })).json?.code, await may()]
      const back = [await withCode(dock, '/remote/devices', { id: tablet.deviceId, allowed: true }), await may()]
      ok(shut[0].asked.json?.code === 'terminalCode' && shut[0].yes.status === 200 && shut[1] === 403 && back0[0].code === 'person' && back0[1] === 'terminalCode' && back0[2] === 403 && back[0].yes.status === 200 && back[1] === 200, 'a phone shut out in Which Devices May Connect there is let back in by you, with the code: not by a program', { shut, back0, back })
      const itself = await theirs.request('POST', '/api/account/signout', {})
      ok(itself.status === 403 && await signedIn(dock), 'nor does a phone it paired itself', itself)
      const asked = await withCookie(dock, cookie, '/account/signout', {})
      const { json: { pass } } = await withCookie(dock, cookie, '/terminal-code', { code: codes(dock, 'sign this computer out').at(-1), ask: asked.json?.ask })
      const other = await withCookie(dock, cookie, '/account', { email: 'dana@example.com' }, 'DELETE', pass)
      const yes = await withCookie(dock, cookie, '/account/signout', {}, 'POST', pass)
      ok(asked.status === 403 && asked.json?.code === 'terminalCode' && /^Only you can sign this computer out of your Bold Bridge account\. Type the code/.test(asked.json.error) && other.status === 403 && yes.status === 200 && !(await signedIn(dock)), 'its own page can, with the code from the terminal, good for that alone', { asked, other, yes })
    } finally { acc.stop() }
  })
} catch (e) { ok(false, `the suite stopped: ${e.stack}`) } finally {
  for (const c of links) try { c.close() } catch { /* closed */ }
  for (const k of kits) k.stop()
  for (const r of relays) r.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
