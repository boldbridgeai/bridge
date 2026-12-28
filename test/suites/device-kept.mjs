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
// And your Bold Bridge account: deleting it, or taking another device off it, is yours in the same way.
//   Before: a program with the key could do both.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, startRelay, startAccounts, checks, until, sleep, asPerson, ROOT, IS_WIN } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { K, json, text } from '../../relay/web/link.js'

const { ok, done } = checks('device-kept')
const relays = []
const kits = []
const links = []
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 3).join(' | ')}`) } }
const kitWith = async (name, { window = true, config = {} } = {}) => {
  const rel = await startRelay(`kept-${name.toLowerCase()}`)
  relays.push(rel)
  const k = await startKit(`kept-${name.toLowerCase()}`, {
    window,
    config: { remoteScreen: { on: true }, ...config },
    env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name, BRIDGE_REMOTE_ICE: 'none', BRIDGE_TEST_SCREEN: 'fake' } },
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
  const [studio, desk, home] = [await kitWith('Studio'), await kitWith('Desk'), await kitWith('Home', { window: false })]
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
  const inTerminal = async (k, name, answer, { first = null } = {}) => {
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
      await until(() => ended !== null, 15000, 100)
      return { c, out: out.slice(out.indexOf('Paired:')), ended }
    } finally { if (ended === null) t.kill() }
  }
  if (!IS_WIN) await part('the terminal, with no app here', async () => {
    const no = await inTerminal(home, 'Not Mine', 'n')
    ok(/Not Mine is New: until you keep it/.test(no.out) && /Not kept\. To keep it later: bridge-ai phones keep/.test(no.out) && no.ended === 0 && (await device(home, no.c.deviceId))?.fresh === true, 'bridge-ai pair says the phone is New and asks: No leaves it so, saying how to later', no.out.slice(0, 600))
    const yes = await inTerminal(home, 'Handy', 'y')
    ok(/Kept: Handy\./.test(yes.out) && yes.ended === 0 && !(await device(home, yes.c.deviceId)).fresh, 'Yes keeps it, there in the terminal', yes.out.slice(0, 600))
    // A program pairs one of its own, called as your phone might be, while the terminal waits for yours.
    const both = await inTerminal(home, 'My Phone', 'y', { first: 'iPhone' })
    ok(/Paired: iPhone\.\r?\nIt paired with a code that wasn't asked for here\. Keep it only if you did this\./.test(both.out) && !/Paired: My Phone\.\r?\nIt paired with a code/.test(both.out) && /Kept: My Phone\./.test(both.out) && (await devices(home)).find((d) => d.name === 'iPhone')?.fresh === true, 'one that pairs with another code while it waits: it says so, and goes on waiting for yours', both.out.slice(0, 900))
    const piped = spawnSync(process.execPath, [CLI, 'phones', 'keep', 'Not Mine'], { cwd: home.dir, env: cliEnv(home), encoding: 'utf8', timeout: 30000, input: 'y\n' })
    ok(/Keep it in a terminal, with bridge-ai phones keep/.test(piped.stdout) && (await device(home, no.c.deviceId))?.fresh === true, 'not in a terminal: nothing is kept, and it says where', piped.stdout + piped.stderr)
    const list = spawnSync(process.execPath, [CLI, 'phones'], { cwd: home.dir, env: cliEnv(home), encoding: 'utf8', timeout: 30000 }).stdout
    ok(/^Not Mine \(New\)/m.test(list) && /^Handy {2}/m.test(list), 'and bridge-ai phones says which are New', list)
    const beside = await inTerminal(studio, 'Side')
    ok(/Side is New: .* Keep it in the Bridge AI app on Studio, or on a phone it already keeps\./.test(beside.out) && !/Keep it\?/.test(beside.out) && (await device(studio, beside.c.deviceId))?.fresh === true, 'with the app here, it says where to keep it and doesn\'t ask', beside.out.slice(0, 600))
  })

  await part('a server with no app', async () => {
    const c = await pair(home, 'Tablet')
    const no = await tried(home.api(keep(c.deviceId), {}))
    ok(no.status === 403 && no.code === 'person', 'a program with the key can\'t keep a phone there', no)
    const page = await tried(asPerson(home, { cookieOnly: true })(keep(c.deviceId), {}))
    ok(page.status === 200 && !(await device(home, c.deviceId)).fresh, 'its own signed-in page can: there\'s no app to do it in', page)
  })

  await part('your account', async () => {
    const acc = await startAccounts('device-kept')
    try {
      const account = acc.accountConfig
      const [pier, dock] = [await kitWith('Pier', { config: { account } }), await kitWith('Dock', { window: false, config: { account } })]
      const signIn = async (as, email) => { await as('/account/code', { email }); await as('/account/verify', { email, code: await acc.code(email) }) }
      const other = async (k, email) => { // another device signed in to the same account
        await acc.call('POST', '/v1/code', { email })
        const x = await acc.call('POST', '/v1/verify', { email, code: await acc.code(email), device: { name: 'Old laptop', kind: 'computer', os: 'mac' } })
        await k.api('/account?fresh=1')
        return (typeof x.json === 'function' ? await x.json() : x).device?.id
      }
      const count = async (k) => (await k.api('/account?fresh=1')).devices?.length
      for (const [k, email, me, not] of [[pier, 'sam@example.com', pier.you, [pier.api, asPerson(pier, { cookieOnly: true })]], [dock, 'dana@example.com', asPerson(dock, { cookieOnly: true }), [dock.api]]]) {
        const where = k === pier ? 'with the app' : 'where there\'s no app'
        await signIn(k.api, email)
        const old = await other(k, email)
        const no = []
        for (const as of not) {
          no.push(await tried(as(`/account/devices/${old}`, undefined, 'DELETE')), await tried(as('/account/verify', { email, code: '000000', replace: old })), await tried(as('/account', { email }, 'DELETE')))
        }
        ok(!!old && no.every((x) => x.status === 403 && x.code === 'person' && /^Only you can .+account/.test(x.said)) && (await k.api('/account')).signedIn && await count(k) === 2, `${where}: a program${k === pier ? ' or a browser tab' : ''} can't take a device off your account or delete it, and it says where you can`, no)
        const off = await tried(me(`/account/devices/${old}`, undefined, 'DELETE'))
        ok(off.status === 200 && await count(k) === 1, `${where}: you can take it off`, off)
        const out = await tried(k.api('/account/signout', {}))
        ok(out.status === 200 && !(await k.api('/account')).signedIn, 'signing this computer out is as it was', out)
        await signIn(k.api, email)
        const gone = await tried(me('/account', { email }, 'DELETE'))
        ok(gone.status === 200 && !(await k.api('/account')).signedIn && (await acc.admin('GET', `/admin/accounts?q=${email.split('@')[0]}@`)).total === 0, `${where}: and you can delete it`, gone)
      }
    } finally { acc.stop() }
  })
} catch (e) { ok(false, `the suite stopped: ${e.stack}`) } finally {
  for (const c of links) try { c.close() } catch { /* closed */ }
  for (const k of kits) k.stop()
  for (const r of relays) r.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
