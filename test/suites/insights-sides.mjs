// Insights' report where work and personal are on accounts of their own, and what its page says about who
// writes it (server/sides.js, report.js; src/components/insights/Write.jsx, Report.jsx, side.js), in
// Chromium and WebKit. Stand-ins for Claude Code, Anthropic's API and Ollama; no real one is asked.
//   Two accounts, a space kept on Work: one picker, by the accounts' own names. Each side's report is made
//     of its own conversations, on its own account and no other, also when that one is at its limit; with
//     its own findings, numbers and each week. One that ran on both is in neither, and that's said.
//   A model that isn't running is said, with Try Again and Choose Another. Those that can't be held to
//     answering are left out of the list, with why. A rule is shown with the message it's from.
//   Where a report can't be started from (a browser tab), it says where. BRIDGE_TEST_PICTURES=1: more pictures.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, asPerson, browser, page, noServiceWorker, shot, changeAnswer, phoneFaults, spills, tapPlace, withoutCutOff, TEST } from '../lib/harness.mjs'
import { reportModel, plainNote, talksIn, givenIn } from '../lib/reportmodel.mjs'

const { ok, done } = checks('insights-sides')
const DAY = 864e5
const PICTURES = process.env.BRIDGE_TEST_PICTURES === '1'
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }
const visible = (l) => l.waitFor({ timeout: 15000 }).then(() => true, () => false)
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }

let k = 0
function talk(home, dir, ago, says) {
  const sid = `0e0e0e0e-0000-4000-a000-${String(++k).padStart(12, '0')}`
  let t = Date.now() - ago * DAY - 3 * 36e5, n = 0
  const base = () => ({ timestamp: new Date(t += 90000).toISOString(), cwd: dir, sessionId: sid, uuid: `${sid}-${n++}`, isSidechain: false })
  const lines = says.flatMap(([you, it]) => [{ type: 'user', ...base(), message: { role: 'user', content: you } }, { type: 'assistant', ...base(), requestId: `r${sid}${n}`, message: { id: `m${sid}${n}`, role: 'assistant', model: 'claude-sonnet-4-5-20250929', usage: { input_tokens: 4, cache_read_input_tokens: 9000, output_tokens: 80 }, content: [{ type: 'text', text: it || 'Done.' }] } }])
  const f = path.join(home, '.claude', 'projects', dir.replace(/[^a-zA-Z0-9]/g, '-'), `${sid}.jsonl`)
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(f, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`)
  return sid
}
// A report as a model would write one from these: two areas, what went wrong twice, and a rule from it.
const writes = (g) => {
  const wrong = g.talks.flatMap((c) => c.wrong.map((w) => `${c.id}.${w.at}`))
  return {
    areas: [...new Set(g.talks.map((c) => c.place))].map((place) => ({ name: `The work in ${place}`, text: `${g.talks.find((c) => c.place === place).goal}, and what came after it.`, ids: g.talks.filter((c) => c.place === place).map((c) => c.id) })),
    well: [], wrong: wrong.length > 1 ? [{ title: 'Agents change more than you asked for', text: 'A small request comes back with extras, and you have them put back.', finding: null, quotes: wrong.slice(0, 3), ids: [] }] : [],
    rules: wrong.length ? [{ text: 'Change only what was asked for.', why: 'You had extras put back.', finding: null, quotes: wrong.slice(0, 1) }] : [], tries: [], prompts: [],
    glance: { working: [{ text: `${g.talks[0]?.goal}.`, ids: [g.talks[0]?.id] }], hindering: [{ text: 'Agents change more than you asked for.', ids: [] }], quick: [], bigger: [] },
  }
}
const open = async (kit, { phone = false, mode = 'light', change, tab = false } = {}) => {
  const w = await page(b, kit.url, { ...(tab ? {} : { window: kit.windowSecret }), phone, mode, before: async (c) => { await noServiceWorker(c); await change?.(c) } })
  const { p } = w
  const press = async (l) => { await l.scrollIntoViewIfNeeded(); await (phone ? l.tap({ timeout: 10000 }) : l.click({ timeout: 10000 })) }
  const settled = () => until(async () => !(await p.locator('.ip :is(.skeleton-rows, [data-looking])').count()) && await p.locator('.ip .rp-head').count() > 0, 60000)
  const go = async () => {
    await until(async () => {
      if (phone) await tapPlace(p, 'insights')
      else await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } })))
      await p.locator('.ip [data-view="overview"]').click({ timeout: 8000 })
      return settled()
    }, 60000)
    await p.waitForTimeout(500)
  }
  const says = (l) => l.innerText({ timeout: 8000 }).then((x) => x.replace(/\s+/g, ' ').trim(), () => '')
  const pick = async (name) => { await press(p.locator('.rp-side .ch-btn')); await press(p.locator('.rp-side [role="menuitemradio"]').filter({ hasText: name })); await p.waitForTimeout(400); await settled() }
  return { ...w, press, go, says, pick, settled, dlg: p.locator('.mt-dialog'), row: p.locator('.rp-write:not([data-each])') }
}

// ---------- Two sides ----------
const WORK = 'claude-aaaa0001'
await part('two sides', async () => {
  let home
  const both = []
  const kit = await startKit('insights-sides', { window: true, config: {}, env: ({ home: h, data }) => {
    home = h
    const garden = path.join(home, 'code', 'garden'), harbor = path.join(home, 'code', 'harbor')
    const mine = [[5, 'Plan the tulip beds'], [4, 'Sort the seed list'], [3, 'Draw the pond'], [2, 'Name the paths']].map(([ago, x], i) => talk(home, garden, ago, [[x], [`No, only the ${['tulips', 'annuals', 'shallow end', 'long one'][i]}`], ['Good']]))
    const work = [[5, 'Fix the crane schedule'], [4, 'Tidy the berth table'], [3, 'Export the pilot rota'], [2, 'Test the lock gates']].map(([ago, x], i) => talk(home, harbor, ago, [[x], [`No, only the ${['night shift', 'last row', 'second week', 'lower gate'][i]}`], ['Good']]))
    both.push(talk(home, harbor, 1, [['Compare the quokka sheets'], ['No, only the totals'], ['Good']]))
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true }); fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{"stand":"in"}')
    fs.mkdirSync(path.join(data, 'accounts', WORK), { recursive: true })
    fs.writeFileSync(path.join(data, 'accounts.json'), JSON.stringify({ accounts: [{ id: WORK, kind: 'claude', label: 'Work', createdAt: new Date(Date.now() - 90 * DAY).toISOString() }], active: { claude: 'claude-default' }, names: { claude: 'Personal' } }))
    // (On both, within one five minutes of a clock's: not known there, and Work's after it.)
    // (Each account's own folder has a note of what ran on it, as Claude Code leaves one.)
    const ran = (dir, s, ago) => { const d = path.join(dir, 'session-env', s), at = new Date(Date.now() - ago * DAY - 3 * 36e5); fs.mkdirSync(d, { recursive: true }); fs.utimesSync(d, at, at) }
    mine.forEach((s, i) => ran(path.join(home, '.claude'), s, 5 - i)); work.forEach((s, i) => ran(path.join(data, 'accounts', WORK), s, 5 - i))
    const now = Date.now()
    fs.writeFileSync(path.join(data, 'account-use.json'), JSON.stringify({ panes: {}, sessions: {}, runs: { [both[0]]: [['claude-default', now - DAY - 3 * 36e5, now - DAY - 3 * 36e5 + 60000], [WORK, now - DAY - 3 * 36e5 + 60000, now - DAY]] } }))
    return {}
  } })
  // Claude Code: asked once (-p), it answers as the report's stand-in does, and notes whose sign-in it was.
  const asIs = path.join(TEST, 'stand-ins', 'claude.cjs')
  kit.program('claude', `const fs=require('node:fs'),path=require('node:path'),os=require('node:os');const a=process.argv.slice(2)
if(!a.includes('-p')||a.includes('--input-format'))require(${JSON.stringify(asIs)})
else (async()=>{const {talksIn,givenIn,plainNote}=await import(${JSON.stringify(pathToFileURL(path.join(TEST, 'lib', 'reportmodel.mjs')).href)});const writes=${writes.toString()}
const text=a[a.indexOf('-p')+1],all=[a.includes('--system-prompt')?a[a.indexOf('--system-prompt')+1]:'',text].join('\\n'),dir=process.env.CLAUDE_CONFIG_DIR||null
const limited=fs.existsSync(path.join(dir||path.join(os.homedir(),'.claude'),'stand-in-limit')),reader=/take short notes/.test(all)
fs.appendFileSync(path.join(os.homedir(),'asked.log'),JSON.stringify({dir,limited,reader,text,off:a.includes('--tools')&&a[a.indexOf('--tools')+1]===''})+'\\n')
const say=(r,bad)=>process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:!!bad,num_turns:1,result:r,session_id:'print-0001',usage:{input_tokens:900,output_tokens:200},modelUsage:{[reader?'claude-haiku-4-5-20251001':'claude-opus-4-5-20251101']:{inputTokens:900,outputTokens:200}}})+'\\n')
if(limited){say("You've hit your weekly limit · resets 4am (America/Los_Angeles)",true);process.exit(1)}
const body=text.slice(text.indexOf('>\\n')+2);say(JSON.stringify(reader?{notes:talksIn(body).map(plainNote)}:writes(givenIn(body))));process.exit(0)})()`)
  const asked = () => { try { return fs.readFileSync(path.join(home, 'asked.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) } catch { return [] } }
  const GARDEN = /tulip|seed list|pond|paths/, HARBOR = /crane|berth|pilot|lock gates/
  try {
    await kit.api('/setup', { name: 'Tester' }); await kit.api('/agents/catalog')
    const me = asPerson(kit, { testHeader: true })
    await until(async () => (await me('/insights/story')).reads > 0, 60000, 300)
    ok((await me('/insights/story')).reads >= 8 && !(await me('/insights/story')).sides?.length, 'two accounts and no space kept on either: one page, and nothing more to pick', (await me('/insights/story')).sides)
    // A space that stays on Work.
    fs.mkdirSync(path.join(home, 'code', 'dock'), { recursive: true })
    await kit.api('/agents/launch', { kind: 'claude', cwd: path.join(home, 'code', 'dock'), prompt: 'busy 1', label: 'One', newSpace: 'Office' })
    const office = await until(async () => (await kit.api('/fleet')).workspaces?.find((x) => x.label === 'Office'), 30000)
    await kit.api(`/workspaces/${encodeURIComponent(office.id)}/account`, { kind: 'claude', account: WORK })
    await until(async () => (await kit.api('/chat/models')).models.some((m) => m.id === 'cli:claude'), 60000, 1000)
    const S = `?side=${WORK}`
    const s0 = await me('/insights/story'), s1 = await me(`/insights/story${S}`)
    ok(s0.sides?.map((x) => x.name).join() === 'Personal,Work' && s0.side === 'main' && s0.reads === 4 && s1.reads === 4 && s1.side === WORK, 'a space kept on Work: two sides, by the accounts\' names, each with its own conversations', [s0.sides, s0.reads, s1.reads])

    const w = await open(kit)
    await w.go()
    const { p } = w
    ok(await p.locator('.rp-side .ch-btn').count() === 1 && await w.says(p.locator('.rp-side .ch-btn')) === 'Personal', 'one small picker, by the account\'s own name', await w.says(p.locator('.rp-end')))
    ok(await w.says(p.locator('.rp-head [data-unknown]')) === '1 conversation isn\'t in any report, so nothing from one side of your work gets into the other\'s. 1 was in spaces or on accounts of more than one side, or in a space put on another account since.', 'and one that ran on both is in neither, which is said, with why', await w.says(p.locator('.rp-head')))
    await w.press(w.row.locator('[data-write="first"]'))
    await visible(w.dlg.locator('[data-goes]'))
    ok(/Claude Code is asked on your account Personal, and on no other\./.test(await w.says(w.dlg)) && /Keys and passwords Bridge AI recognizes are taken out first/.test(await w.says(w.dlg)), 'what goes: through which account, and that recognized keys are taken out', await w.says(w.dlg))
    await shot(p, `${tag}sides-ask`)
    await w.press(w.dlg.locator('[data-write="go"]'))
    ok(!!(await until(async () => await p.locator('.rp[data-by="model"]').count() === 1 && !(await w.row.count()), 40000)), 'Personal\'s is written', await w.says(w.row))
    const one = asked()
    ok(one.length >= 2 && one.every((x) => x.dir === null && x.off) && one.some((x) => GARDEN.test(x.text)) && !one.some((x) => HARBOR.test(x.text) || /quokka/.test(x.text)), 'from its own conversations, on its own account, with Claude Code\'s tools off', one.map((x) => [x.dir, x.off, HARBOR.test(x.text)]))
    const page1 = await w.says(p.locator('.ip-body'))
    ok(GARDEN.test(page1) && !HARBOR.test(page1) && !/harbor/.test(page1), 'and nothing of Work\'s is on its page', /.{0,40}(harbor|crane|berth|pilot).{0,40}/.exec(page1)?.[0])
    await p.evaluate(() => { document.querySelector('.ip-body').scrollTop = 0 })
    await w.press(p.locator('.rp-side .ch-btn')); await p.waitForTimeout(250)
    await shot(p, `${tag}sides-picker`)
    await w.press(p.locator('.rp-side [role="menuitemradio"]').filter({ hasText: 'Work' })); await p.waitForTimeout(500); await w.settled()
    ok(!!(await until(async () => await p.locator('.rp[data-by="rules"]').count() === 1 && await visible(w.row.locator('[data-write="first"]')), 20000)), 'Work picked: its own page, with none written yet', await w.says(w.row))
    // At its limit: said, and no other account is used.
    fs.writeFileSync(path.join(kit.data, 'accounts', WORK, 'stand-in-limit'), '')
    let from = asked().length
    const writeIt = async () => { await w.press(w.row.locator('[data-write="first"], [data-write="try"]')); await visible(w.dlg.locator('[data-goes]')); const says = await w.says(w.dlg); await w.press(w.dlg.locator('[data-write="go"]')); return says }
    ok(/on your account Work, and on no other/.test(await writeIt()), 'its dialog names Work')
    ok(await visible(p.locator('.rp-write[data-failed]')) && /limit on Work.*This report stays on Work, so no other account was used\./.test(await w.says(w.row)), 'at Work\'s limit: it says so', await w.says(w.row))
    const two = asked().slice(from)
    ok(two.length > 0 && two.every((x) => String(x.dir).includes(WORK)), 'and it wasn\'t asked on the other account', two.map((x) => x.dir))
    fs.rmSync(path.join(kit.data, 'accounts', WORK, 'stand-in-limit'))
    from = asked().length
    await writeIt()
    ok(!!(await until(async () => await p.locator('.rp[data-by="model"]').count() === 1 && !(await w.row.count()), 40000)), 'Work\'s is written', await w.says(w.row))
    const three = asked().slice(from)
    ok(three.length >= 2 && three.every((x) => String(x.dir).includes(WORK)) && three.some((x) => HARBOR.test(x.text)) && !three.some((x) => GARDEN.test(x.text) || /quokka/.test(x.text)), 'from Work\'s conversations, on Work', three.map((x) => [x.dir, GARDEN.test(x.text)]))
    const dir = path.join(kit.data, 'insights')
    ok(HARBOR.test(JSON.stringify(read(path.join(dir, 'sides', WORK, 'story.json')))) && !HARBOR.test(['story.json', 'notes.json', 'findings.json'].map((f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8') } catch { return '' } }).join('')), 'and kept beside Personal\'s, not in it', fs.readdirSync(dir))
    // Each week is each side's own.
    await w.press(p.locator('[data-each] [data-weekly]'))
    ok(!!(await until(async () => (await me(`/insights/story${S}`)).weekly === true, 8000)) && (await me('/insights/story')).weekly === false, 'each week, turned on for Work alone')
    ok((await p.locator('.nm .in-period [role="tab"]').allInnerTexts()).join() === '7 days,30 days' && !/garden/.test(await w.says(p.locator('.nm'))), 'The Numbers are Work\'s too', await w.says(p.locator('.nm')).then((x) => x.slice(0, 300)))
    await p.reload(); await w.go()
    ok(await w.says(p.locator('.rp-side .ch-btn')) === 'Work' && HARBOR.test(await w.says(p.locator('.rp'))), 'opened again, it\'s where you left it')
    const cut = await spills(p, '.ip'); ok(!Object.keys(cut).length, 'nothing cut short', cut)
    await shot(p, `${tag}sides-work`)
    ok(!withoutCutOff(w.errors).length, 'no page errors', w.errors)
    await w.ctx.close()
    for (const o of PICTURES ? [{ phone: true }, { mode: 'dark' }, { phone: true, mode: 'dark' }] : [{ phone: true }]) {
      const m = await open(kit, o)
      await m.go()
      await m.press(m.p.locator('.rp-side .ch-btn')); await m.p.waitForTimeout(300)
      const at = await m.p.locator('.rp-side .menu').evaluate((x) => { const r = x.getBoundingClientRect(); return { left: r.left, right: r.right, wide: innerWidth } })
      ok(at.left >= 0 && at.right <= at.wide, `${o.phone ? 'phone' : 'computer'}${o.mode ? ', dark' : ''}: the accounts to pick are all on the screen`, at)
      await shot(m.p, `${tag}sides-${o.phone ? 'phone-' : ''}${o.mode === 'dark' ? 'dark-' : ''}picker`)
      await m.p.keyboard.press('Escape')
      if (o.phone) { const x = await phoneFaults(m.p, '.rp'); ok(!Object.keys(x).length, `phone${o.mode ? ', dark' : ''}: the picker and the rest fit`, x) }
      await m.ctx.close()
    }
    // (A long name for one, on a narrow phone.)
    const n = await open(kit, { phone: true, change: (c) => changeAnswer(c, /\/api\/insights\/story(\?.*)?$/, (x) => ({ ...x, sides: (x.sides || []).map((y) => ({ ...y, name: `${y.name} for the harbor office and everyone in it` })) })) })
    await n.p.setViewportSize({ width: 320, height: 640 }); await n.go()
    // (Its own name is the one thing that may be cut; the list has it whole.)
    const f = await phoneFaults(n.p, '.rp'), more = Object.keys(f).filter((x) => x !== 'cut' || f.cut.length > 1)
    await n.press(n.p.locator('.rp-side .ch-btn')); await n.p.waitForTimeout(250)
    const over = await n.p.evaluate(() => ['.rp-end', '.rp-side .menu'].map((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && [...e.querySelectorAll('.menu-item')].every((x) => x.scrollWidth <= x.clientWidth + 1) }))
    ok(!more.length && over.every(Boolean), 'a long name at 320 px ends in "…" with the buttons beside it, and is whole in the list', [f, over])
    await shot(n.p, `${tag}sides-phone-long`)
    await n.ctx.close()
    // Delete This Record: both.
    await me('/insights/you/record', undefined, 'DELETE')
    ok(!fs.existsSync(path.join(dir, 'sides', WORK, 'story.json')) && !fs.existsSync(path.join(dir, 'story.json')) && !(await me(`/insights/story${S}`)).weekly, 'Delete This Record takes both sides\'', fs.existsSync(path.join(dir, 'sides')) && fs.readdirSync(path.join(dir, 'sides'), { recursive: true }))
  } finally { await kit.stop?.() }
})

// ---------- Who writes it, on the page ----------
await part('who writes it', async () => {
  const model = await reportModel({ write: writes })
  let up = true, home, away = null
  const LOCAL = 'ollama:harbor-local:8b'
  const ollama = http.createServer((req, res) => {
    if (!up) return req.socket.destroy()
    let y = ''; req.on('data', (c) => { y += c }); req.on('end', () => {
      const send = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
      if (req.url === '/api/tags') return send({ models: [{ name: 'harbor-local:8b', model: 'harbor-local:8b', details: { parameter_size: '8B' }, ...(away ? { remote_host: away, remote_model: 'harbor-big:120b' } : {}) }] })
      if (req.url === '/api/show') return send({ model_info: { 'llama.context_length': 65536 }, capabilities: ['completion'], details: { parameter_size: '8B' } })
      if (req.url === '/api/ps') return send({ models: [{ name: 'harbor-local:8b', context_length: 65536 }] })
      const x = JSON.parse(y || '{}'), all = (x.messages || []).map((m) => m.content).join('\n')
      send({ model: x.model, message: { role: 'assistant', content: JSON.stringify(/take short notes/.test(all) ? { notes: talksIn(all.slice(all.indexOf('<conversations'))).map(plainNote) } : writes(givenIn(all))) }, done: true, prompt_eval_count: 100, eval_count: 50 })
    })
  })
  await new Promise((r) => ollama.listen(0, '127.0.0.1', r))
  const kit = await startKit('insights-sides-who', { window: true, env: (x) => {
    home = x.home
    const dir = path.join(home, 'code', 'harbor')
    for (const [ago, a, c] of [[9, 'Add a crane schedule', 'I only asked for the night shift. Put the day shift back.'], [7, 'Tidy the berth table', 'No, only the last row. Leave the others as they were.'], [5, 'Export the pilot rota', 'That is still wrong, only the second week.'], [3, 'Test the lock gates', 'Good, keep that']]) talk(home, dir, ago, [[a], [c], ['Good']])
    return model.env
  } })
  try {
    await kit.api('/setup', { name: 'Tester' })
    await kit.api('/providers/ollama', { values: { OLLAMA_HOST: `http://127.0.0.1:${ollama.address().port}` } }, 'PUT')
    await until(async () => (await kit.api('/chat/models')).models.some((m) => m.id === LOCAL), 30000, 500)
    const me = asPerson(kit, { testHeader: true })
    await until(async () => (await me('/insights/story')).reads >= 4, 60000, 300)

    // A browser tab: it's there to read, and says where it's started.
    const t = await open(kit, { tab: true })
    await t.go()
    ok(!(await t.p.locator('[data-write="first"]').count()) && /It's written in the Bridge AI app on .+, or on a phone paired with it\./.test(await t.says(t.row)), 'in a browser tab: where it\'s written, and no button that would be refused', await t.says(t.row))
    await t.ctx.close()

    // Models left out, said in a line. (Two sign-ins that can't be held to answering, in the plan's answer.)
    const w = await open(kit, { change: (c) => changeAnswer(c, /\/api\/insights\/story\/plan/, (x) => ({ ...x, not: ['Codex', 'Cursor'] })) })
    await w.go()
    const { p } = w
    await w.press(w.row.locator('[data-write="first"]'))
    await visible(w.dlg.locator('[data-goes]'))
    ok(/Codex and Cursor can't be held to reading and answering only, so what you said isn't given to them\./.test(await w.says(w.dlg.locator('[data-left-out]'))), 'models left out of the list, and why, in one line', await w.says(w.dlg))
    await w.press(w.dlg.locator('.ms-btn'))
    await w.press(p.locator('[role="option"], .mp-row, .ms-row').filter({ hasText: 'Harbor Local 8B' }).first())
    ok(!!(await until(async () => /It all stays on this computer\./.test(await w.says(w.dlg.locator('[data-goes]'))), 10000)), 'one here, picked: it all stays here', await w.says(w.dlg))
    await shot(p, `${tag}who-ask`)
    await w.press(w.dlg.locator('[data-write="go"]'))
    ok(!!(await until(async () => /^Written today by Harbor Local 8B/.test(await w.says(p.locator('.rp-by').first())), 40000)) && !model.sent.length, 'and it\'s the one that writes it', await w.says(p.locator('.rp-by').first()))
    // A rule, with what it's from.
    const rule = p.locator('.rp [data-rule="own"]').first()
    ok(/^Change only what was asked for\./.test(await w.says(rule)) && /From what you said/.test(await w.says(rule.locator('[data-source]'))) && /I only asked for the night shift\. Put the day shift back\./.test(await w.says(rule.locator('[data-source] q'))), 'a rule is shown with the message of yours it\'s from', await w.says(rule))
    await rule.scrollIntoViewIfNeeded(); await p.waitForTimeout(200)
    await shot(p, `${tag}who-rule`)

    // It isn't running, with something new to read since. (Over as this is written.)
    talk(home, path.join(home, 'code', 'harbor'), -0.1192, [['Move the buoy list'], ['No, only the red ones'], ['Good']])
    await kit.api('/insights?refresh=1'); up = false
    await until(async () => (await me('/insights/story/plan')).why === 'missing', 15000, 500)
    await p.reload(); await w.go()
    const gone = p.locator('.rp-write[data-missing]')
    ok(await visible(gone) && /^Harbor Local 8B isn't running on this computer, so nothing was sent\. No other model was asked in its place\. Try Again Choose Another…$/.test(await w.says(gone)), 'its model isn\'t running: that\'s said, with Try Again and Choose Another…', await w.says(w.row))
    await p.evaluate(() => { document.querySelector('.ip-body').scrollTop = 0 }); await p.waitForTimeout(200)
    await shot(p, `${tag}who-missing`)
    await w.press(gone.locator('[data-write="try"]')); await p.waitForTimeout(1200)
    ok(await visible(gone) && !model.sent.length, 'Try Again while it isn\'t: the same, and nothing sent', model.sent.length)
    await w.press(gone.locator('[data-write="other"]'))
    ok(await visible(w.dlg) && /isn't running/.test(await w.says(w.dlg)) && await w.dlg.locator('[data-write="go"]').isDisabled(), 'Choose Another…: nothing is picked in its place', await w.says(w.dlg))
    await w.press(w.dlg.locator('button', { hasText: /^Cancel$/ }))
    up = true
    await until(async () => (await me('/insights/story/plan')).ok, 30000, 1000)
    await p.reload(); await w.go()
    ok(/1 conversation since, about [\d.]+K tokens with Harbor Local 8B\./.test(await w.says(p.locator('.rp-new'))), 'running again: Bring It Up to Date, with whom beside it', await w.says(p.locator('.rp-by').first()))
    ok(await w.says(p.locator('.rp-new [data-where]')) === 'On this computer.', 'and where it runs', await w.says(p.locator('.rp-new')))
    // The same name, passed on to Ollama's servers since the page was opened: shown again before anything goes.
    away = 'https://ollama.com:443'
    const was = (await me('/insights/story')).report.at
    await w.press(p.locator('[data-write="again"]'))
    ok(await visible(w.dlg.locator('[data-moved]')) && await w.says(w.dlg.locator('[data-moved]')) === 'Harbor Local 8B now runs on Ollama\'s servers, not on this computer, so nothing was sent.' && (await me('/insights/story')).report.at === was, 'pressed when it runs somewhere else by now: nothing goes, and it\'s asked about again', await w.says(w.dlg))
    ok(await until(async () => /Harbor Local 8B runs on Ollama's servers, not on this computer\./.test(await w.says(w.dlg.locator('[data-goes]'))), 10000) && !/It all stays on this computer/.test(await w.says(w.dlg)), 'with where it goes now', await w.says(w.dlg))
    await shot(p, `${tag}where-ask`)
    await w.press(w.dlg.locator('button', { hasText: /^Cancel$/ }))
    ok(await visible(p.locator('.rp-write[data-moved]')) && /Look at where it goes now, and write it or choose another\. Look Again…$/.test(await w.says(p.locator('.rp-write[data-moved]'))), 'closed, the page still says so, with Look Again…', await w.says(w.row))
    await p.reload(); await w.go()
    ok(await until(async () => await w.says(p.locator('.rp-new [data-where]')) === 'On Ollama\'s servers, not on this computer.', 10000) && await visible(p.locator('.rp-write[data-moved]')), 'opened again: beside the button too', await w.says(p.locator('.rp-new')))
    await p.evaluate(() => { document.querySelector('.ip-body').scrollTop = 0 }); await p.waitForTimeout(200)
    await shot(p, `${tag}where-moved`)
    const small = await open(kit, { phone: true }); await small.go(); await visible(small.p.locator('.rp-write[data-moved]'))
    const fit = await phoneFaults(small.p, '.rp'); ok(!Object.keys(fit).length, 'phone: that fits, with whole targets', fit)
    await shot(small.p, `${tag}where-phone`); await small.ctx.close()
    await w.press(p.locator('[data-write="look-again"]'))
    await until(async () => !(await w.dlg.locator('[data-write="go"]').isDisabled()), 10000)
    await w.press(w.dlg.locator('[data-write="go"]'))
    ok(!!(await until(async () => { const r = (await me('/insights/story')).report; return r.at !== was && r.ran.writes.key === 'ollama.com' }, 40000)), 'looked at and agreed to: it\'s written there', (await me('/insights/story')).report.ran)
    away = null
    const back = await me('/insights/story/plan')
    await me('/insights/story', { who: back.who, takes: back.takes, places: back.places })
    await until(async () => { const r = await me('/insights/story'); return !r.job && r.report.ran.writes.key === 'here' }, 40000)
    ok(!withoutCutOff(w.errors).length, 'no page errors', w.errors)
    await w.ctx.close()

    // What only shows in time: a week's tries used up, and more than there was room for. (In the answer.)
    const late = await open(kit, { change: (c) => changeAnswer(c, /\/api\/insights\/story(\?.*)?$/, (x) => ({ ...x, unknown: 14, two: 2, weekly: true, asked: true, gaveUp: Date.now() - DAY, error: { text: 'Opus 4.5 didn\'t answer with something that can be read. Try again, or pick another model.', at: new Date().toISOString(), code: 'unreadable', alone: true }, report: { ...x.report, n: { ...x.report.n, read: 412, of: 750 } } })) })
    await late.go()
    ok(/It isn't brought up to date each week any more It was tried 4 times, the last on .+\. Bring it up to date yourself and it goes on each week from then\. Opus 4\.5 didn't answer/.test(await late.says(late.row)), 'each week, stopped after its tries: that\'s said, and how it goes on', await late.says(late.row))
    ok(/from 412 of 750 conversations/.test(await late.says(late.p.locator('.rp-by').first())), 'and from how many of how many', await late.says(late.p.locator('.rp-by').first()))
    ok(await late.says(late.p.locator('[data-unknown]')) === '14 conversations aren\'t in any report, so nothing from one side of your work gets into the other\'s. 2 were in spaces or on accounts of more than one side, or in a space put on another account since. Bridge AI can\'t be certain which side 12 are on. That\'s so for an agent with one sign-in for both, run outside Bridge AI, while it was closed or before it noted every space.', 'how many are in neither side\'s, and why', await late.says(late.p.locator('[data-unknown]')))
    await shot(late.p, `${tag}who-stopped`)
    // Delete This Record says what it can't reach.
    await late.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-insights-at', { detail: { section: 'record' } }))); await late.p.waitForTimeout(600)
    await late.press(late.p.locator('.iy-record .link-btn.danger'))
    ok(/An agent that wrote a report or took notes for one keeps its own log of that/.test(await late.says(late.dlg)), 'Delete This Record says an agent\'s own log of it stays', await late.says(late.dlg))
    await shot(late.p, `${tag}who-delete`)
    await late.ctx.close()
    // Your spaces on other accounts than when it was written: what moves is said, and nothing goes by one press.
    const TURNED = 'No space is on the account Work any more, so what was said in its spaces is part of this report now.'
    const turn = (c) => changeAnswer(c, /\/api\/insights\/story(\?.*)?$/, (x) => ({ ...x, turned: TURNED, weekly: true, asked: true, error: { text: `${TURNED} Nothing was sent.`, at: new Date().toISOString(), code: 'moved', alone: true } }))
    for (const phone of [false, true]) {
      const c = await open(kit, { phone, change: turn })
      await c.go()
      const row = c.p.locator('[data-turned]')
      await visible(row)
      ok(await c.says(row) === `What goes into this report has changed ${TURNED} It isn't brought up to date by itself until you've looked at it and written it again. Look Again…` && await c.p.locator('.rp-write[role="alert"]').count() === 1, `${phone ? 'phone: ' : ''}spaces put on other accounts since: what moves, said once, and that each week waits`, await c.says(row))
      await shot(c.p, `${tag}who-turned${phone ? '-phone' : ''}`)
      if (phone) { const f = await phoneFaults(c.p, '.rp'); ok(!Object.keys(f).length, 'phone: it fits, with whole targets', f) }
      else {
        await c.press(row.locator('[data-write="look-again"]'))
        await visible(c.dlg.locator('[data-goes]'))
        ok(await c.dlg.locator('[data-write="go"]').count() === 1, 'and what goes now is shown before it\'s written', await c.says(c.dlg))
      }
      await c.ctx.close()
    }
    const m = await open(kit, { phone: true, change: (c) => changeAnswer(c, /\/api\/insights\/story\/plan/, () => ({ ok: false, why: 'missing', text: 'Harbor Local 8B isn\'t running on this computer, so nothing was sent.', model: 'Harbor Local 8B', what: 'writes', who: LOCAL, reads: 5, of: 5, can: [] })) })
    await m.go()
    await visible(m.p.locator('[data-missing]'))
    const x = await phoneFaults(m.p, '.rp'); ok(!Object.keys(x).length, 'phone: it fits, with whole targets', x)
    await shot(m.p, `${tag}who-phone-missing`)
    if (await m.p.locator('.rp [data-rule="own"]').count()) { await m.p.locator('.rp [data-rule="own"]').first().scrollIntoViewIfNeeded(); await m.p.waitForTimeout(200); await shot(m.p, `${tag}who-phone-rule`) }
    await m.ctx.close()
  } finally { await kit.stop?.(); ollama.closeAllConnections(); ollama.close(); await model.close() }
})
// ---------- New agents put on Work's account for a while, and back ----------
// (As when the other account is at its limit. What's said in your own spaces is in no report meanwhile; the report
// and its notes stay on the disk, and are there again as it's put back.)
await part('new agents on another account, and back', async () => {
  const model = await reportModel({ write: writes })
  const kit = await startKit('insights-sides-back', { window: true, env: ({ home, data }) => {
    const where = {}
    for (const [i, x] of ['Plan the tulip beds', 'Sort the seed list', 'Draw the pond', 'Name the paths'].entries()) {
      const from = Date.now() - (2 + i) * DAY - 3 * 36e5, sid = talk(home, path.join(home, 'code', 'garden'), 2 + i, [[x], ['No, only the first'], ['Good']])
      const ran = path.join(home, '.claude', 'session-env', sid); fs.mkdirSync(ran, { recursive: true }); fs.utimesSync(ran, new Date(from), new Date(from))
      where[`claude:${sid}`] = { from, at: from + 20 * 60000, s: [['w2', 'Garden', '~claude-default']], out: [] }
    }
    fs.writeFileSync(path.join(data, 'activity.json'), JSON.stringify({ runs: [], where }))
    fs.writeFileSync(path.join(data, 'accounts.json'), JSON.stringify({ accounts: [{ id: WORK, kind: 'claude', label: 'Work', createdAt: new Date(Date.now() - 90 * DAY).toISOString() }], active: { claude: 'claude-default' } }))
    fs.writeFileSync(path.join(data, 'space-accounts.json'), JSON.stringify({ spaces: [{ key: 'w1', name: 'Office', accounts: { claude: { id: WORK, label: 'Work' } }, at: new Date().toISOString() }] }))
    return { ...model.env, BRIDGE_MYTIME_WEEKS_MS: '1500' }
  } })
  try {
    await kit.api('/setup', { name: 'Tester' })
    const me = asPerson(kit, { testHeader: true }), mine = () => me('/insights/story?side=main'), dir = path.join(kit.data, 'insights')
    const kept = () => [read(path.join(dir, 'story.json'))?.areas?.length || 0, Object.keys(read(path.join(dir, 'notes.json'))?.notes || {}).length]
    const turn = (id) => kit.restart(() => { const f = path.join(kit.data, 'accounts.json'), j = read(f); j.active.claude = id; fs.writeFileSync(f, JSON.stringify(j)) })
    await until(async () => (await mine()).reads >= 4, 60000, 300)
    await me('/insights/story?side=main', { who: 'anthropic:claude-opus-4-5-20251101' }); await until(async () => !(await mine()).job, 60000, 200); await me('/insights/story/weekly?side=main', { on: true })
    const was = kept(), sent = model.sent.length, wrote = (await mine()).report?.at
    ok(was[0] > 0 && was[1] === 4 && !!wrote, 'a report, and its notes, on the disk', was)
    await turn(WORK)
    await until(async () => (await mine()).unknown >= 4, 40000, 300)
    await new Promise((r) => setTimeout(r, 4000)) // (the hourly look, every 1.5 s here, has been by)
    const v = await mine()
    ok(kept().join() === was.join(), 'new agents on Work\'s account: the report and the notes stay on the disk', [kept(), was])
    ok(v.reads === 0 && !v.report?.areas?.length && /New agents start on another account now/.test(v.turned || ''), 'the page shows nothing from conversations that are in no report now, and says what changed', { reads: v.reads, areas: v.report?.areas?.length, turned: v.turned })
    ok(model.sent.length === sent, 'and nothing was sent', model.sent.length - sent)
    await turn('claude-default')
    const back = await until(async () => { const x = await mine(); return x.reads >= 4 && x.report && x }, 40000, 300)
    ok(back?.report?.at === wrote && back.report.areas.length === was[0] && !back.turned && back.weekly && kept().join() === was.join(), 'put back: the same report, its notes and Each Week', back && { at: back.report?.at, wrote, turned: back.turned, weekly: back.weekly, kept: kept() })
  } finally { await kit.stop?.(); await model.close() }
})

// A report held back, for your spaces moved about since: what isn't on its side is kept and not shown, and a
// rule that is shown is saved where it says, as itself.
const held = async (name, { seed, write, spaces: at }, go) => {
  const model = await reportModel({ write })
  let spaces = at
  const acc = { claude: { id: WORK, label: 'Work' } }, since = new Date().toISOString()
  const put = (data) => fs.writeFileSync(path.join(data, 'space-accounts.json'), JSON.stringify({ spaces: spaces.map(([key, n]) => ({ key, name: n, accounts: acc, at: since })) }))
  const kit = await startKit(name, { window: true, env: ({ home, data }) => {
    fs.writeFileSync(path.join(data, 'activity.json'), JSON.stringify({ runs: [], where: seed(home) }))
    fs.writeFileSync(path.join(data, 'accounts.json'), JSON.stringify({ accounts: [{ id: WORK, kind: 'claude', label: 'Work', createdAt: new Date(Date.now() - 90 * DAY).toISOString() }], active: { claude: 'claude-default' }, names: { claude: 'Personal' } }))
    put(data)
    return { ...model.env, BRIDGE_MYTIME_WEEKS_MS: '1500' }
  } })
  try {
    await kit.api('/setup', { name: 'Tester' })
    const me = asPerson(kit, { testHeader: true }), story = (side = 'main') => me(`/insights/story?side=${side}`)
    const disk = (side = 'main') => { const d = path.join(kit.data, 'insights', ...(side === 'main' ? [] : ['sides', side])); return { report: read(path.join(d, 'story.json')), notes: Object.keys(read(path.join(d, 'notes.json'))?.notes || {}).length } }
    const wrote = async (side, n) => { await until(async () => (await story(side)).reads >= n, 60000, 300); await me(`/insights/story?side=${side}`, { who: 'anthropic:claude-opus-4-5-20251101' }); await until(async () => !(await story(side)).job, 60000, 200) }
    // (The hourly look, every 1.5 s here, goes by too.)
    const move = async (list, also) => { spaces = list; await kit.restart(() => { put(kit.data); also?.() }); await until(async () => !!(await story()).words, 20000, 300); await new Promise((r) => setTimeout(r, 5000)) }
    await go({ kit, me, story, disk, wrote, move })
  } finally { await kit.stop?.(); await model.close() }
}
const RULES = { garden: 'Always keep the garden list in a table.', shed: 'Always write the shed notes in short lines.' }
const plainly = (g) => ({ areas: g.talks.map((c) => ({ name: c.goal.split(' ').slice(0, 4).join(' '), text: `${c.goal}.`, ids: [c.id] })), well: [], wrong: [], tries: [], prompts: [], glance: {},
  rules: g.talks.filter((c) => /tulip|kelp/i.test(c.goal)).sort((x, y) => /tulip/i.test(y.goal) - /tulip/i.test(x.goal)).map((c) => ({ text: /tulip/i.test(c.goal) ? RULES.garden : RULES.shed, why: 'You said so.', quotes: [`${c.id}.u2`] })) })
await part('a rule of a report that\'s held back', async () => {
  await held('insights-sides-rule', { spaces: [['w1', 'Office']], write: plainly, seed: (home) => {
    const g = talk(home, path.join(home, 'code', 'garden'), 3, [['Plan the tulip beds'], [RULES.garden], ['Good']]), from = Date.now() - 3 * DAY - 3 * 36e5
    const d = talk(home, path.join(home, 'code', 'shed'), 2, [['Sort the kelp shelf'], [RULES.shed], ['Good']])
    // (The account's own folder has a note of what ran on it, as Claude Code leaves one.)
    for (const [sid, ago] of [[g, 3], [d, 2]]) { const f = path.join(home, '.claude', 'session-env', sid), on = new Date(Date.now() - ago * DAY - 3 * 36e5); fs.mkdirSync(f, { recursive: true }); fs.utimesSync(f, on, on) }
    return { [`claude:${g}`]: { from, at: from + 20 * 60000, s: [['w2', 'Garden', '~claude-default']], out: [] } }
  } }, async ({ kit, me, story, disk, wrote, move }) => {
    await wrote('main', 2)
    ok(disk().report?.rules.map((x) => x.text).join() === [RULES.garden, RULES.shed].join(), 'a report with a rule for each of two projects', disk().report?.rules.map((x) => x.text))
    await move([['w1', 'Office'], ['w2', 'Garden']])
    const v = await story()
    ok(v.turned && v.report?.rules.length === 1 && v.report.rules[0].text === RULES.shed && disk().report?.rules.length === 2, 'the space of one goes on Work\'s account: only the other is shown, and both are kept', { shown: v.report?.rules.map((x) => x.text), kept: disk().report?.rules.length })
    const w = await open(kit)
    await w.go()
    const row = w.p.locator('[data-rule="own"]').filter({ hasText: 'shed notes' })
    await w.press(row.locator('[data-does="rule"]')); await w.press(row.getByRole('button', { name: 'Save Rule' }))
    const saved = await visible(w.p.locator('[data-rule="own"][data-saved]').filter({ hasText: 'shed notes' }))
    await w.p.context().close()
    const inMemory = async (dir) => { const { project } = await me('/memory/projects/at', { paths: [path.join(kit.home, 'code', dir)] }).catch(() => ({})); return project ? JSON.stringify(await me(`/memory/projects/${project.id}`)) : '' }
    const [shed, garden] = [await inMemory('shed'), await inMemory('garden')]
    ok(saved && shed.includes(RULES.shed) && !garden.includes(RULES.shed), 'saved from the page, it\'s in its own project\'s memory and not in the other\'s', { saved, shed: shed.includes(RULES.shed), garden: garden.includes(RULES.shed) })
    ok(disk().report?.rules.filter((x) => x.saved).map((x) => x.text).join() === RULES.shed, 'and it\'s the one that says so', disk().report?.rules.filter((x) => x.saved).map((x) => x.text))
    const wrong = await me('/insights/story/rule?side=main', { i: 0, at: v.report.at, was: RULES.shed, text: RULES.shed }).catch((e) => e.status)
    ok(wrong === 404, 'a place in the list that\'s another rule\'s now saves nothing', wrong)
  })
})
await part('a space with another name, and its own again', async () => {
  let n = 0
  const codex = (home, ago, first) => {
    const sid = `0c0c0c0c-0000-4000-a000-${String(++n).padStart(12, '0')}`, from = Date.now() - ago * DAY - 3 * 36e5, dir = path.join(home, 'code', 'dock')
    let at = from
    const line = (type, payload) => JSON.stringify({ timestamp: new Date(at += 40000).toISOString(), type, payload }), msg = (role, text) => line('response_item', { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] })
    const d = new Date(from).toISOString(), f = path.join(home, '.codex', 'sessions', d.slice(0, 4), d.slice(5, 7), d.slice(8, 10), `rollout-${d.slice(0, 19).replace(/:/g, '-')}-${sid}.jsonl`)
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(f, `${[line('session_meta', { id: sid, cwd: dir }), line('turn_context', { model: 'gpt-5.2-codex' }), ...[first, 'No, only the first', 'Good'].flatMap((x) => [msg('user', x), msg('assistant', 'Done.')])].join('\n')}\n`)
    return [`codex:${sid}`, { from, at, s: [['w1', 'Office', WORK]], out: [] }]
  }
  await held('insights-sides-name', { spaces: [['w1', 'Office']], write: plainly, seed: (home) => Object.fromEntries([1, 2, 3].map((i) => codex(home, 1 + i, `Fix the crane list ${i}`))) }, async ({ kit, me, story, disk, wrote, move }) => {
    await wrote(WORK, 3)
    const was = disk(WORK)
    ok(was.report?.areas.length === 3 && was.notes === 3, 'Work\'s report, from Codex in its space', [was.report?.areas.length, was.notes])
    await move([['w1', 'Dock']])
    const v = await story(WORK), now = disk(WORK)
    ok(now.report?.areas.length === 3 && now.notes === 3, 'the space has another name: the report and its notes stay on the disk', [now.report?.areas.length, now.notes])
    ok(v.report || /isn't shown\. It's kept/.test(v.turned || ''), 'and when nothing of it is shown, the page says it\'s kept', { report: !!v.report, turned: v.turned })
    // Each Week on, the report a week old, and a new conversation there: the one that's kept isn't written over.
    await me(`/insights/story/weekly?side=${WORK}`, { on: true })
    const file = path.join(kit.data, 'insights', 'sides', WORK, 'story.json'), old = new Date(Date.now() - 8 * DAY).toISOString()
    await move([['w1', 'Dock']], () => {
      fs.writeFileSync(file, JSON.stringify({ ...read(file), at: old }))
      fs.rmSync(path.join(kit.data, 'insights', 'stats.json'), { force: true }) // (the logs are read again, not taken from ten minutes ago)
      const a = path.join(kit.data, 'activity.json'), j = read(a), [key, x] = codex(kit.home, 1, 'Paint the crane rails')
      fs.writeFileSync(a, JSON.stringify({ ...j, where: { ...j.where, [key]: { ...x, s: [['w1', 'Dock', WORK]] } } }))
    })
    const u = await until(async () => { const y = await story(WORK); return y.reads === 1 && y }, 20000, 300); await new Promise((r) => setTimeout(r, 5000))
    ok(u && u.weekly && disk(WORK).report?.at === old && disk(WORK).report.areas.length === 3, 'and it isn\'t written over by itself, a week later', { reads: u?.reads, weekly: u?.weekly, at: disk(WORK).report?.at, areas: disk(WORK).report?.areas.map((x) => x.name) })
    await me(`/insights/story/weekly?side=${WORK}`, { on: false })
    await move([['w1', 'Office']])
    const z = await story(WORK)
    ok(z.report?.areas.length === 3 && !z.turned && z.report.at === old, 'its own name again: the same report', { areas: z.report?.areas.length, turned: z.turned })
  })
})

await b.close()
done()
