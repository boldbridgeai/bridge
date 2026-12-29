// The settings file, edited whole (Settings › Advanced) or a setting at a time: what's yours alone to
// turn on is looked for the same by either way, and all of it, whatever else the settings hold. A group
// that isn't one ("meetings": "x") is refused, and so are settings that can't be checked: nothing is saved.
//   Before: one that couldn't be read ended the look, and the rest of the file was saved unlooked at.
// And whatever way they come: under a name every object has already (__proto__), which is never a
// setting's, or in a backup's settings, looked at as Settings' own are.
//   Before: that name's settings were what every setting not said fell back on; a backup's, not looked at.
// The Talk key and dictation's, which turn the microphone on from any app, are changed only by you, and
// never to a key everybody edits with (⌘C). One set before stays, and works.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, asPerson, rawFetch, IS_MAC } from '../lib/harness.mjs'

const { ok, done } = checks('settings-kept')
let kit = null
try {
  kit = await startKit('settings-kept', { window: true, config: { meetings: { screenWatch: false }, obsidianSync: { on: true, memory: false } } })
  await kit.api('/setup', { name: 'Tester' })
  const file = () => JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8'))
  const tried = (p) => p.then(() => ({ status: 200 }), (e) => ({ status: e.status, code: e.code || e.j?.code, said: e.message }))
  const raw = (more, by = kit.api) => tried(by('/settings/raw', { text: JSON.stringify({ ...file(), ...more }) }, 'PUT'))
  const patch = (more, by = kit.api) => tried(by('/settings', more, 'PATCH'))
  // As it was after each: what's refused saves none of it.
  const same = async (fn) => { const was = JSON.stringify(file()); const r = await fn(); return { ...r, same: JSON.stringify(file()) === was } }

  const yours = [['the screen', { computerUse: { here: true } }], ['Finder\'s Quick Actions', { mac: { quickActions: true } }], ['Computer Use\'s model', { computerUse: { model: 'claude:sonnet' } }], ['About You shared', { memory: { shareAboutYou: true } }]]
  for (const [what, more] of yours) {
    const alone = await same(() => raw(more))
    const beside = []
    for (const bad of [{ meetings: 'x' }, { meetings: 5 }, { trials: 'x' }, { desktop: ['x'] }, { meetings: { captureRules: { x: 1 } } }]) beside.push(await same(() => raw({ ...more, ...bad })))
    const patched = await same(() => patch({ ...more, meetings: 'x' }))
    ok(alone.status === 403 && alone.same && [...beside, patched].every((r) => [400, 403].includes(r.status) && r.same), `${what}: not turned on by a program with the whole file, nor beside a group that isn't one`, { alone, beside, patched })
  }
  const named = await same(() => raw({ meetings: 'x' }))
  ok(named.status === 400 && named.said === '"meetings" in the settings holds a group ({ ... }), so nothing was saved.' && named.same, 'a group that isn\'t one is refused, saying which', named)
  const byYou = await same(() => raw({ meetings: 'x' }, asPerson(kit)))
  ok(byYou.status === 400 && byYou.same, 'in the app\'s own window too: a slip there isn\'t saved', byYou)

  // Left out rather than set: what the next start would make of it counts.
  const { screenWatch, ...meetings } = file().meetings
  const unsaid = [await same(() => raw({ meetings: { ...meetings, callVideo: true } })), await same(() => patch({ meetings: { screenWatch: null, callVideo: true } }))]
  ok(screenWatch === false && unsaid.every((r) => r.status === 403 && r.code === 'person' && r.same), 'watching the call\'s window isn\'t turned on by leaving its switch out for the next start to settle', unsaid)
  // In two saves, then a start: one that's neither on nor off, or left out where that says nothing yet.
  const odd = { patched: await same(() => patch({ meetings: { screenWatch: 'x', callVideo: false } })), 'the file': await same(() => raw({ meetings: { ...meetings, screenWatch: 1 } })), 'by you': await same(() => patch({ meetings: { screenWatch: 'x' } }, asPerson(kit))) }
  for (const [k, f] of [['meetings', 'callVideo'], ['mcpServer', 'on'], ['obsidianSync', 'memory'], ['usage', 'everywhere'], ['remoteScreen', 'on'], ['shareLinks', 'on'], ['memory', 'shareAboutYou'], ['mac', 'quickActions'], ['desktop', 'dockHidden'], ['bots', 'on'], ['computerUse', 'here'], ['trials', 'meeting-board']]) odd[`${k}.${f}`] = await same(() => patch({ [k]: { [f]: 'yes' } }))
  ok(Object.values(odd).every((r) => r.status === 400 && r.same) && odd.patched.said === '"screenWatch" in "meetings" in the settings is true or false, so nothing was saved.', 'a switch saved as neither on nor off: refused, by anyone, saying which', odd)
  const steps = [await patch({ meetings: { screenWatch: null, callVideo: false } }), await raw({ meetings: { ...meetings, callVideo: false } })]
  const between = file().meetings
  steps.push(await patch({ meetings: { callVideo: true } }))
  await kit.restart()
  ok(steps.every((r) => r.status === 200) && between.screenWatch === false && file().meetings.screenWatch === false && file().meetings.callVideo === true, 'left out, then Speakers From the Call\'s Video turned on, then a start: still off', { steps, between, now: file().meetings })
  await kit.restart(() => fs.writeFileSync(path.join(kit.data, 'config.json'), JSON.stringify({ ...file(), meetings: { ...file().meetings, screenWatch: 'x', callVideo: true }, shareLinks: { on: 'no' }, bots: { on: 0 } })))
  const found = file()
  ok(found.meetings.screenWatch === false && found.meetings.callVideo === true && found.shareLinks.on === false && found.bots.on === false && (await kit.api('/config')).features?.['share-links'] === false && /settings: meetings\.screenWatch, shareLinks\.on, bots\.on was neither on nor off/.test(kit.log()), 'one in the file already, as it starts: off, and it\'s said', { meetings: found.meetings, share: found.shareLinks, bots: found.bots })
  await asPerson(kit)('/settings', { shareLinks: null, bots: null, meetings: { callVideo: false } }, 'PATCH')
  const far = (body, m, u) => rawFetch(`${kit.url}/api${u}`, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${kit.key}`, 'x-bridge-relay': 'phone-test' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, code: (await r.json().catch(() => ({}))).code }))
  const vault = [await same(() => far({ obsidianSync: { memory: null } }, 'PATCH', '/settings')), await same(() => far({ text: JSON.stringify({ ...file(), obsidianSync: { on: true } }) }, 'PUT', '/settings/raw'))]
  ok(vault.every((r) => r.status === 403 && r.code === 'here' && r.same), 'nor Memory in Your Vault turned back on from elsewhere by leaving it out', vault)

  const plain = [await raw({ units: 'metric', mail: null }), await patch({ meetings: { callVideo: true } })]
  ok(plain.every((r) => r.status === 200) && file().units === 'metric' && file().meetings.callVideo === true && file().meetings.screenWatch === false, 'control: the rest saves, whole or a setting at a time', plain)
  const mine = await raw({ mac: { quickActions: true } }, asPerson(kit))
  ok(mine.status === 200 && file().mac?.quickActions === true, 'control: the app\'s own window turns on what\'s yours to', mine)

  const main = IS_MAC ? 'Command' : 'Control'
  const byProg = []
  for (const more of [{ talk: { key: 'Control+Alt+K' } }, { talk: { key: `${main}+C`, background: true } }, { talk: { background: !IS_MAC } }, { dictation: { key: 'Control+Alt+D' } }, { dictation: { background: true } }, { dictation: { background: false } }, { ask: { shortcut: 'Control+Alt+J' } }, { ask: { key: 'Control+Alt+H' } }]) for (const by of [kit.api, asPerson(kit, { cookieOnly: true })]) byProg.push(await same(() => patch(more, by)), await same(() => raw(more, by)))
  ok(byProg.every((r) => r.status === 403 && r.code === 'person' && r.same), 'the Talk key, dictation\'s and Ask\'s, and whether other apps hear them: not changed by a program, nor a browser tab beside the app', byProg)
  const taken = []
  for (const k of [...'CVXZASQW'].map((x) => `${main}+${x}`).concat(`${main}+Tab`, 'Tab', 'K', 'Space', 'Return', 'Escape')) for (const [g, f] of [['talk', 'key'], ['dictation', 'key'], ['ask', 'shortcut'], ['ask', 'key']]) taken.push([k, await same(() => patch({ [g]: { [f]: k } }, asPerson(kit)))])
  ok(taken.every(([k, r]) => r.status === 400 && r.same && (/\+[A-Z]$/.test(k) ? /^(⌘|Ctrl\+)[A-Z] can't be picked: every app uses it for editing or closing/ : /^Bridge AI can't use .+ as a key\. Pick a letter/).test(r.said)), 'nor to one everybody edits or closes with, or one that\'s typed, by anyone, saying why', taken)
  const picked = await patch({ talk: { key: 'Control+Alt+K', background: true }, dictation: { key: 'Control+Alt+D', background: true }, ask: { shortcut: 'Control+Alt+J', key: 'Control+Alt+H' } }, asPerson(kit))
  const keysNow = async () => { const c = await kit.api('/config'); return [c.talk.key, c.dictation.key, c.ask.shortcut, c.ask.key].join() }
  ok(picked.status === 200 && await keysNow() === 'Control+Alt+K,Control+Alt+D,Control+Alt+J,Control+Alt+H' && file().dictation.background === true, 'control: any other, by you', { picked, now: await keysNow() })
  await kit.restart(() => fs.writeFileSync(path.join(kit.data, 'config.json'), JSON.stringify({ ...file(), talk: { key: `${main}+S` }, dictation: { key: `${main}+W` }, ask: { shortcut: `${main}+X`, key: `${main}+Z` } })))
  const kept = [await keysNow(), await patch({ talk: { follow: false } }), await raw({ units: 'metric' }), await keysNow()]
  ok(kept[0] === `${main}+S,${main}+W,${main}+X,${main}+Z` && kept[1].status === 200 && kept[2].status === 200 && kept[3] === kept[0], 'one you had before is still your key, and the rest still saves', kept)
  await patch({ talk: null, dictation: null, ask: null }, asPerson(kit))

  // What turns a microphone, the screen or a key outside the app on, or keeps the microphone on longer: turned that
  // way only by you, whichever way the settings are changed; the other way by anyone.
  const listens = [['trials', 'ask-anywhere', true, false], ['dictation', 'on', true, false], ['talk', 'follow', true, false], ['meetings', 'detect', true, false], ['meetings', 'callAudio', true, false], ['meetings', 'autoStop', false, true], ['meetings', 'quietEnd', false, true], ['remoteScreen', 'on', true, false]]
  const row = async ([g, f, yours, anyones]) => {
    const [safe, again] = [{ [g]: { [f]: anyones } }, { [g]: { [f]: yours } }]
    const out = { off: (await patch(safe)).status, back: [] }
    for (const by of [kit.api, asPerson(kit, { cookieOnly: true })]) out.back.push(await same(() => patch(again, by)), await same(() => raw({ [g]: { ...file()[g], [f]: yours } }, by)), ...(yours && ['dictation', 'talk', 'meetings'].includes(g) ? [await same(() => patch({ [g]: { [f]: null } }, by))] : []))
    out.you = (await patch(again, asPerson(kit))).status
    out.now = file()[g]?.[f]
    await patch(safe)
    return [`${g}.${f}`, out, out.off === 200 && out.back.every((r) => r.status === 403 && r.code === 'person' && r.same) && out.you === 200 && out.now === yours]
  }
  const rows = []
  for (const x of listens) rows.push(await row(x))
  ok(rows.every((r) => r[2]), 'what turns a microphone, the screen or a key outside the app on, or on for longer: only by you, however it\'s changed; the other way by anyone', rows.filter((r) => !r[2]))
  const use = [(await tried(kit.api('/setup/use', { use: 'agents' }))).status, await same(() => tried(kit.api('/setup/use', { use: 'both' }))), (await tried(asPerson(kit)('/setup/use', { use: 'both' }))).status, file().meetings.detect ?? null]
  ok(use[0] === 200 && use[1].status === 403 && use[1].same && use[2] === 200, 'nor calls noticed again by a program saying what you use Bridge AI for', use)
  await patch(Object.fromEntries(['talk', 'dictation', 'remoteScreen', 'trials'].map((k) => [k, null])), asPerson(kit))
  await patch({ meetings: { detect: null, callAudio: null, autoStop: null, quietEnd: null } }, asPerson(kit))

  // Named __proto__, constructor or prototype, at any depth: never saved, nor taken as the settings'.
  const wide = { computerUse: { here: true }, remoteScreen: { on: true }, mcpServer: { on: true } }
  const mcp = () => rawFetch(`${kit.url}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${kit.key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }).then((r) => r.status)
  const on = async () => { const f = (await kit.api('/config')).features || {}; return { mcp: await mcp(), screen: f['remote-screen'] ?? null, settings: JSON.stringify(f) } }
  const before = await on()
  const rawText = (text, by = kit.api) => tried(by('/settings/raw', { text }, 'PUT'))
  const holding = (name, more) => `{${JSON.stringify(name)}:${JSON.stringify(more)},${JSON.stringify(file()).slice(1)}`
  const sent = {}
  for (const name of ['__proto__', 'constructor', 'prototype']) {
    sent[`${name}, the file`] = await same(() => rawText(holding(name, wide)))
    sent[`${name}, deep in it`] = await same(() => rawText(JSON.stringify({ ...file(), home: { on: true, tiles: [{ x: 0 }] } }).replace('"x":0', `${JSON.stringify(name)}:${JSON.stringify(wide)}`)))
    sent[`${name}, one setting`] = await same(() => patch(JSON.parse(`{${JSON.stringify(name)}:${JSON.stringify(wide)}}`)))
    sent[`${name}, in one`] = await same(() => patch(JSON.parse(`{"mail":{${JSON.stringify(name)}:{"on":true}}}`)))
  }
  sent['by the app\'s own window'] = await same(() => rawText(holding('__proto__', wide), asPerson(kit)))
  const after = await on()
  ok(Object.values(sent).every((r) => r.status === 400 && r.same && /can't be/.test(r.said)) && JSON.stringify(after) === JSON.stringify(before) && before.mcp !== 200, 'a name every object has (__proto__, constructor, prototype), at any depth and by either way: refused, nothing is saved, and nothing it says is on', { sent, before, after })
  ok(sent['__proto__, the file'].said === '"__proto__" can\'t be the name of a setting, so nothing was saved.', 'saying which', sent['__proto__, the file'].said)
  // In the file already (written by hand, or by a version before): not taken as the settings', and gone with the next change.
  fs.writeFileSync(path.join(kit.data, 'config.json'), holding('__proto__', wide))
  await patch({ units: 'imperial' })
  const read = await on()
  ok(JSON.stringify(read) === JSON.stringify(before) && file().units === 'imperial' && !fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8').includes('__proto__'), 'one in the file already is left out as it\'s read, and settings still save', read)
  // Any other request with such a field: refused before it's merged into anything.
  const any = await rawFetch(`${kit.url}/api/machines/name`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${kit.key}` }, body: '{"name":"Desk","more":[{"\\u005f_proto__":{"on":true}}]}' }).then(async (r) => ({ status: r.status, said: (await r.json()).error }))
  ok(any.status === 400 && /can't be named/.test(any.said) && (await kit.api('/config')).deviceName !== 'Desk' && file().deviceName === undefined, 'a request with a field named __proto__ does nothing, whatever it\'s for', any)
  ok((await tried(kit.api('/machines/name', { name: '__proto__' }))).status === 200, 'control: as words, it\'s a name like any other')
  await kit.api('/machines/name', { name: '' })

  // A backup's settings: past the same checks, by who applies it.
  const passphrase = 'a long enough passphrase'
  const cfgFile = path.join(kit.data, 'config.json')
  await patch({ mac: { quickActions: null } }) // (off is anyone's)
  const mineNow = file()
  fs.writeFileSync(cfgFile, JSON.stringify({ ...mineNow, units: 'metric', enterKey: 'mod', meetings: { ...mineNow.meetings, screenWatch: true } }))
  const made = await kit.api('/backup/file', { passphrase })
  fs.writeFileSync(cfgFile, JSON.stringify(mineNow))
  const open = async () => (await kit.api('/backup/open', { file: JSON.stringify(made), passphrase })).id
  const parts = { bots: false, connections: false, chief: false, settings: true }
  const byProgram = await tried(kit.api('/backup/apply', { id: await open(), parts }).then((r) => r.problems))
  const r1 = await kit.api('/backup/apply', { id: await open(), parts })
  ok(file().meetings.screenWatch === false && file().enterKey === 'mod' && r1.settings.includes('enterKey') && r1.problems.length === 1 && /^Not brought here: Watch the call's window by itself\. The screen is turned on in Bridge AI's own window/.test(r1.problems[0]), 'a backup whose settings turn on what\'s yours to, applied by a program: that one is left out, by its name and with why, and the rest is brought', { byProgram, problems: r1.problems, saved: r1.settings, screenWatch: file().meetings.screenWatch })
  const none = await startKit('settings-kept-none', { config: { meetings: { screenWatch: false } } })
  try {
    await none.api('/setup', { name: 'Tester' })
    const page = asPerson(none, { cookieOnly: true })
    const r = await page('/backup/apply', { id: (await page('/backup/open', { file: JSON.stringify(made), passphrase })).id, parts })
    const now = JSON.parse(fs.readFileSync(path.join(none.data, 'config.json'), 'utf8'))
    ok(now.enterKey === 'mod' && now.meetings.screenWatch === false && r.problems.length === 1 && /^Not brought here: Watch the call's window by itself\. The screen is turned on from a phone paired with /.test(r.problems[0]), 'on a server with no app, its own page: the rest is brought there too, and it says where that one is turned on', { problems: r.problems, enterKey: now.enterKey })
  } finally { none.stop() }
  const r2 = await asPerson(kit)('/backup/apply', { id: await open(), parts })
  ok(!r2.problems.length && r2.settings.includes('meetings') && file().meetings.screenWatch === true, 'control: applied in the app\'s own window, they are', { problems: r2.problems, settings: r2.settings })
} catch (e) { ok(false, `the suite stopped: ${e.stack}`) } finally { kit?.stop() }
process.exit(done().fail ? 1 : 0)
