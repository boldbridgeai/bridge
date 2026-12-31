// Messages sent to a Claude Code agent while it's at work, with a stand-in Claude Code
// (stand-ins/claude.cjs "busy", test/lib/busy.mjs) that works a while on each and queues what's
// typed meanwhile as Claude Code does. In the browser named by BRIDGE_TEST_BROWSER:
//   three messages sent from a phone while it works: each shows as queued and says so (a phone has
//   no hover, and the line saying so showed only on hover), none goes into the agent meanwhile, and
//   then each goes in on its own, in order, once, exactly as written (one has two lines), and shows
//   in the chat (typed into a busy Claude Code, they were joined into one, or taken in where its
//   chat didn't show them);
//   the same on a desktop (1440 px, light and dark), with one taken back (never sent) and one
//   changed before it went (the change is what goes); Enter with the caret back in what's written
//   (src/enter.js) a new line, in the message box while it works (not queued, the hint saying only
//   ⌘⏎ sends now) and in the queued one being changed (the hint saying ⌘⏎ saves, which
//   it does);
//   two sent at once to an agent that's free: one goes in and the other waits its turn (the
//   second found the first still in the input box and cleared it);
//   and what a send says, by the computer's answer (Dictations' Send to an agent): "Queued for" a
//   busy agent with its place in line, "Sent to" one that's free (it said "Sent to" either way).
//   and none lost on the way: what's held kept over a full disk, a computer asleep, an agent started again and
//   a stop in the middle of handing them over, or of typing one in; one your computer refuses, or that was on its way when the page
//   was reloaded, back in its own agent's message box with why, wherever you are by then; one held while the
//   page hears nothing from your computer still shown; and no answer for a while, said;
//   and held for an agent that's closed for good: said as you close it (or by a notification, closed
//   anywhere else), kept, on its row in History, and back in its message box with why once it's opened again,
//   on a computer and a phone; for one that can't be opened again, in the box a new agent is started from;
//   one that was being typed in as its agent closed, or left in that agent's own box: back once, or not at all
//   where its log has it.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { checks, until, sleep, page, shot, withoutCutOff, asPerson, ROOT } from '../lib/harness.mjs'
import { busyKit, LIGHT, DARK, enc, same, openChat, seesWorking, sendFrom, bubbles, userMsgs } from '../lib/busy.mjs'

const { ok, done } = checks('busy-queue')
const { kit, b, tag, got, agentOf, queueOf, launch, working, release, settled, phone: phone_, wentIn } = await busyKit('busy-queue', { env: ({ data }) => ({
  // An agent that's gone is let go of after 12 s here, not two minutes; and each notification is written down.
  BRIDGE_TEST_GONE_MS: '12000', BRIDGE_TEST_NOTES: path.join(data, 'notes.log'),
  NODE_OPTIONS: `--import=${pathToFileURL(path.join(ROOT, 'test', 'stand-ins', 'notes.mjs')).href}`,
}) })
const notes = () => { try { return fs.readFileSync(path.join(kit.data, 'notes.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((n) => n.kind === 'not-sent') } catch { return [] } }

try {
  await kit.api('/setup', { name: 'Tester' })
  ok((await kit.api('/agents/catalog')).some((a) => a.kind === 'claude' && a.installed), 'the stand-in Claude Code is found')

  // ---------- Three messages from a phone while it works ----------
  {
    // It works on what it's asked next until the test has looked (a held turn): on a slow computer the
    // checks took longer than a turn of a few seconds, and what was queued went in before they were done.
    const ag = await launch('Refunds', 'busy 3 hold 3')
    await settled(ag, 3)
    const { ctx, p, errors } = await phone_(LIGHT, 390)
    await openChat(p, ag.paneId)
    await kit.api(`/agents/${enc(ag.paneId)}/prompt`, { text: 'Start on the refunds' })
    ok(!!(await seesWorking(p)), 'phone: the chat shows it at work', await agentOf(ag.paneId))
    const msgs = ['Check the refunds first', 'Then the credits:\nboth currencies', 'And say what you changed ☕']
    for (const m of msgs) await sendFrom(p, m, { touch: true })
    const shown = await until(async () => { const x = await bubbles(p); return x.length === 3 && x.every((y) => /Edit/.test(y.says)) && x }, 8000, 100) || await bubbles(p)
    ok(same(shown.map((x) => x.text), msgs), 'phone: the three show as queued, in the order sent, as written', shown)
    ok(shown.length === 3 && shown.every((x) => /Queued, sends when the agent is free/.test(x.says) && /Edit/.test(x.says) && /Remove/.test(x.says) && x.shown), 'phone: each says it\'s queued, with Edit and Remove, showing without a hover', shown)
    ok(same(await queueOf(ag.paneId), msgs), 'your computer holds all three, in order', await queueOf(ag.paneId))
    ok((await p.locator('.composer textarea').inputValue()) === '', 'the message box is empty again')
    await shot(p, `${tag}busy-queued-phone-light-390`)
    await sleep(1500)
    ok(!got(ag.sessionId).some((x) => msgs.some((m) => x.text.includes(m.split('\n')[0]))), 'none goes into the agent while it works', got(ag.sessionId))
    release(ag)
    const g = await wentIn(ag, msgs)
    ok(same(g.map((x) => x.text), ['busy 3 hold 3', 'Start on the refunds', ...msgs]) && g.every((x) => x.how === 'turn'), 'then each goes in on its own, in order, once, exactly as written', g)
    const chat = await until(async () => { const u = await userMsgs(p); return msgs.every((m) => u.includes(m)) && !(await bubbles(p)).length && u }, 20000, 300)
    ok(!!chat, 'and shows in the chat, nothing left queued', chat || { users: await userMsgs(p), queued: await bubbles(p) })
    await shot(p, `${tag}busy-delivered-phone-light-390`)
    ok(errors.length === 0, 'phone: no page errors', errors)
    await ctx.close()
  }

  // ---------- The same on a desktop: one taken back, one changed ----------
  for (const look of [LIGHT, DARK]) {
    const ag = await launch(`Credits ${look.mode}`, 'busy 3 hold 3')
    await settled(ag, 3)
    const { ctx, p, errors } = await page(b, kit.url, { ...look, width: 1440, height: 900 })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await openChat(p, ag.paneId)
    await kit.api(`/agents/${enc(ag.paneId)}/prompt`, { text: 'Start on the credits' })
    ok(!!(await seesWorking(p)), `desktop ${look.mode}: the chat shows it at work`, await agentOf(ag.paneId))
    const msgs = [`Look at the ${look.mode} credits`, 'Skip the old ones', 'Then the totals']
    // (What the page sent and heard back, and the box after each: once, on GitHub, the third was nowhere,
    // and nothing said whether it had left the box.)
    const went = []
    const sends = (r) => r.method() === 'POST' && /\/(queue|prompt|steer)$/.test(r.url())
    p.on('request', (r) => { if (sends(r)) went.push([r.url().split('/').pop(), JSON.parse(r.postData() || '{}').text]) })
    p.on('response', async (r) => { if (sends(r.request())) went.push([r.status(), (await r.text().catch(() => '')).slice(0, 200)]) })
    for (const m of msgs) { await sendFrom(p, m, { touch: false }); went.push(['box', await p.locator('.composer textarea').inputValue()]) }
    const shown = await until(async () => { const x = await bubbles(p); return x.length === 3 && x }, 8000, 100)
    ok(!!shown && same(shown.map((x) => x.text), msgs), `desktop ${look.mode}: the three show as queued, in order`, shown || { chat: await bubbles(p), computer: await queueOf(ag.paneId), box: await p.locator('.composer textarea').inputValue(), went })
    await p.locator('.msg.queued', { hasText: 'Skip the old ones' }).locator('button', { hasText: 'Remove' }).click()
    // (By your computer and in the chat: the chat hears of it from the computer a moment later, and
    // what's read of it next counted the one taken back while it hadn't.)
    const takenBack = await until(async () => same(await queueOf(ag.paneId), [msgs[0], msgs[2]]) && same((await bubbles(p)).map((x) => x.text), [msgs[0], msgs[2]]), 5000, 100)
    ok(!!takenBack, `desktop ${look.mode}: one taken back`, { computer: await queueOf(ag.paneId), chat: await bubbles(p) })
    // While it works, the caret back in what's written: Enter is a new line there (it isn't queued),
    // and the hint says only ⌘⏎ sends now.
    const box = p.locator('.composer textarea')
    await box.fill('Look at the refunds too')
    for (let i = 0; i < 4; i++) await box.press('ArrowLeft')
    await box.press('Enter')
    const busyHint = await until(async () => { const x = (await p.locator('.composer-stack .busy-hint').innerText().catch(() => '')).replace(/\s+/g, ' ').trim(); return /^Working( · \d+ queued)? · (⌘|Ctrl)⏎ send now$/.test(x) && x }, 4000, 100)
    ok((await box.inputValue()) === 'Look at the refunds\n too' && (await bubbles(p)).length === 2 && !!busyHint, `desktop ${look.mode}: while it works, Enter with the caret back in the words is a new line, not queued, and the hint says ⌘⏎ sends now`, { box: await box.inputValue(), hint: await p.locator('.composer-stack .busy-hint').innerText().catch(() => '') })
    await box.fill('')
    // Changing a queued one, Enter as in the box: with the caret back in it a new line (the hint
    // saying ⌘⏎ saves), and ⌘⏎ saves; Save does too.
    await p.locator('.msg.queued', { hasText: 'Then the totals' }).locator('button', { hasText: 'Edit' }).click()
    const edit = p.locator('.queued-edit')
    await edit.fill('Then the totals, both currencies')
    await shot(p, `${tag}busy-queued-desktop-${look.mode}-1440`)
    for (let i = 0; i < 16; i++) await edit.press('ArrowLeft')
    await edit.press('Enter')
    const said = await until(async () => /^(⌘|Ctrl)⏎ to save$/.test((await p.locator('.msg.queued.editing .enter-hint').innerText().catch(() => '')).trim()), 4000, 100)
    ok((await edit.inputValue()) === 'Then the totals,\n both currencies' && !!said && (await p.locator('.msg.queued.editing').count()) === 1, `desktop ${look.mode}: changing a queued one, Enter with the caret back in it is a new line, and the hint says ⌘⏎ saves`, { box: await edit.inputValue(), hint: await p.locator('.msg.queued.editing .msg-time').innerText().catch(() => '') })
    await shot(p, `${tag}smart-enter-queued-edit-${look.mode}`, { clip: await p.locator('.msg.queued.editing').boundingBox().then((r) => ({ x: r.x - 16, y: r.y - 16, width: r.width + 32, height: r.height + 32 })) })
    await edit.press('Backspace')
    // ⌘⏎ saves in the light; Save in the dark.
    if (look === LIGHT) await edit.press('ControlOrMeta+Enter')
    else await p.locator('.msg.queued.editing').locator('button', { hasText: 'Save' }).click()
    const want = [msgs[0], 'Then the totals, both currencies']
    ok(!!(await until(async () => same(await queueOf(ag.paneId), want), 5000, 100)), `desktop ${look.mode}: and one changed before it goes`, await queueOf(ag.paneId))
    ok(!!(await until(async () => same((await bubbles(p)).map((x) => x.text), want), 5000, 100)), `desktop ${look.mode}: the chat shows the two left, the change in place`, await bubbles(p))
    release(ag)
    // What's left going in: once is enough (the light one).
    if (look === LIGHT) {
      const g = await wentIn(ag, want)
      ok(same(g.map((x) => x.text), ['busy 3 hold 3', 'Start on the credits', ...want]), `desktop ${look.mode}: what's left goes in, in order, once each; the one taken back never does`, g)
    }
    ok(errors.length === 0, `desktop ${look.mode}: no page errors`, errors)
    await ctx.close()
  }

  // ---------- Two sent at once to an agent that's free (a phone sending the next before the first's answer came) ----------
  {
    // Its screen repainted in pieces, as a terminal on Windows hands it over: a look in between
    // isn't taken for a menu covering its input box.
    const ag = await launch('Payouts', 'busy 2 3 blink')
    await settled(ag, 2)
    const two = ['Check the payouts', 'And the fees']
    const rs = await Promise.all(two.map((text, i) => kit.api(`/agents/${enc(ag.paneId)}/prompt`, { text, cid: `at-once-${i}` })))
    const first = rs.findIndex((r) => !r.queued)
    const order = first < 0 ? two : [two[first], two[1 - first]]
    ok(first >= 0 && rs.filter((r) => r.queued).length === 1 && !rs.some((r) => /menu or dialog/.test(r.reason || '')), 'two sent at once to an agent that\'s free, its screen repainting: one goes in, the other waits its turn (not "a menu or dialog is open")', rs)
    const g = await wentIn(ag, two)
    ok(same(g.map((x) => x.text), ['busy 2 3 blink', ...order]) && g.every((x) => x.how === 'turn'), 'and both go in, one after the other, each on its own (the second used to find the first still in the input box and clear it)', g)
  }

  // ---------- What your computer holds, held: the line itself (server/queue.js), on a clock of its own ----------
  {
    const home = path.join(kit.home, 'line')
    fs.mkdirSync(home, { recursive: true })
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import fs from 'node:fs'; import path from 'node:path'
      const q = await import(${JSON.stringify(new URL('../../server/queue.js', import.meta.url).href)})
      const { cacheFile } = await import(${JSON.stringify(new URL('../../server/paths.js', import.meta.url).href)})
      const out = {}, file = cacheFile('queue.json'), dir = path.dirname(file), real = Date.now
      let ahead = 0; Date.now = () => real() + ahead
      const texts = (p) => (q.all()[p] || []).map((x) => x.text)
      out.letGo = []; let full = true
      q.onLetGo?.((pane, items) => { if (full) { full = false; throw new Error('no space') } out.letGo.push([pane, items.map((x) => x.text)]) })
      const idle = (id) => ({ paneId: id, kind: 'claude', status: 'idle' }), box = async () => ['─'.repeat(60), '❯ ', '─'.repeat(60)].join('\\n')
      // A full disk: refused, and not held here as well.
      q.add('w1:p1', 'Before'); fs.chmodSync(dir, 0o500)
      try { q.add('w1:p1', 'With the disk full', { cid: 'full' }); out.full = 'taken' } catch { out.full = 'refused' }
      out.fullHeld = texts('w1:p1'); fs.chmodSync(dir, 0o700)
      // Asleep right after one look that missed the agent; then gone for good.
      await q.deliver([], async () => {}, box); ahead += 8 * 3600e3; await q.deliver([], async () => {}, box)
      out.slept = texts('w1:p1')
      for (let i = 0; i < 40; i++) { ahead += 5000; await q.deliver([], async () => {}, box) }
      out.gone = texts('w1:p1')
      // Started again in another pane: what's held goes with it, in order, before what was sent there since.
      q.add('w1:p2', 'One'); q.add('w1:p2', 'Two'); q.add('w1:p3', 'Three')
      q.follow?.('w1:p2', 'w1:p3'); out.followed = [texts('w1:p2'), texts('w1:p3')]
      // Two agents free at once, stopped while the second's is typed in: the first's went, so it's not in the file.
      q.add('w1:p4', 'Went in'); const both = [idle('w1:p3'), idle('w1:p4')].reverse()
      await q.deliver(both, async () => {}, box); ahead += 4000
      const went = []
      await q.deliver(both, async (id, text) => { went.push(text); if (went.length === 2) out.onDisk = Object.values(JSON.parse(fs.readFileSync(file, 'utf8'))).flat().map((x) => x.text); return {} }, box)
      out.went = went
      // A new conversation begun in its terminal, then moved before the next look: what was written before that isn't for the one there now.
      const wait = () => new Promise((r) => setTimeout(r, 15))
      q.add('w1:p5', 'For the one before'); await wait(); q.begins('w1:p5', real()); await wait(); q.add('w1:p5', 'For this one'); await wait()
      q.follow('w1:p5', 'w1:p6'); await q.deliver([{ ...idle('w1:p6'), status: 'working' }], async () => ({}), box)
      out.moved = q.all()['w1:p6'].map((x) => [x.text, !!x.past])
      // Its agent gone while one is still being typed in: that one's let go of only if it didn't go in.
      q.add('w1:p7', 'Going in'); let end = null; await q.deliver([idle('w1:p7')], async () => ({}), box); ahead += 4000
      const typing = q.deliver([idle('w1:p7')], () => new Promise((r) => { end = r }), box); while (!end) await wait()
      for (let i = 0; i < 40; i++) { ahead += 5000; await q.deliver([], async () => {}, box) }
      const its = () => [texts('w1:p7'), out.letGo.filter(([p]) => p === 'w1:p7').length]
      out.during = its(); end({}); await typing; out.after = its()
      // Kept to go back in a message box: each once, also when it couldn't be written down at first, and with the words
      // in it that aren't known to be yours.
      const n = await import(${JSON.stringify(new URL('../../server/notsent.js', import.meta.url).href)}), at = new Date().toISOString()
      const them = [{ id: 'a', text: 'Mine', at, origin: 'person' }, { id: 'b', text: 'Mine, with some of its words', at, origin: 'quoted', others: ['some of its words'] }, { id: 'c', text: 'From a program', at }]
      fs.chmodSync(dir, 0o500); try { n.keep('w1:p8', them) } catch { out.unkept = n.count(n.START) }
      fs.chmodSync(dir, 0o700); n.keep('w1:p8', them); out.kept = n.take(null, 'a page').map((x) => [x.text, x.others || []])
      console.log(JSON.stringify(out)); process.exit(0)`], { env: { ...process.env, BRIDGE_HOME: home, HOME: home }, cwd: ROOT, encoding: 'utf8' })
    let r = null
    try { r = JSON.parse(run.stdout.trim().split('\n').at(-1)) } catch { /* said below */ }
    ok(r?.full === 'refused' && same(r.fullHeld, ['Before']), 'one that can\'t be written down (a full disk) is refused, not held as well', r || run.stderr.slice(-600))
    ok(same(r?.slept, ['Before']) && same(r.gone, []), 'a computer that slept right after an agent was missed once still has its messages when it wakes; gone for two minutes of looking, they\'re let go', r)
    ok(same(r?.letGo?.filter(([p]) => p === 'w1:p1'), [['w1:p1', ['Before']]]), 'and handed on as they are, to go back in a message box, not dropped (again the next look, where they couldn\'t be written down)', r)
    ok(same(r?.followed, [[], ['One', 'Two', 'Three']]), 'an agent started again in another pane: what\'s held for it goes with it, in order', r)
    ok(same(r?.moved, [['For the one before', true], ['For this one', false]]), 'moved to another pane right after a new conversation began in it: one written before that comes back, the other waits its turn', r?.moved)
    ok(same(r?.during, [['Going in'], 0]) && same(r?.after, [[], 0]), 'its agent gone while one is being typed in: not let go of as well, and it went in', { during: r?.during, after: r?.after })
    ok(r?.unkept === 0 && same(r.kept, [['Mine', []], ['Mine, with some of its words', ['some of its words', 'Mine, with some of its words']]]), 'let go of: yours are kept once each, also after they couldn\'t be written down, with what in them isn\'t known to be yours; a program\'s isn\'t', { unkept: r?.unkept, kept: r?.kept })
    ok(r?.went?.length === 2 && same(r.onDisk?.filter((x) => x === r.went[0]), []), 'stopped while the next is typed in: one that went in already isn\'t kept to go again', r)
  }

  // ---------- One your computer refuses, or that the page didn't hear about ----------
  {
    const [one, two] = [await launch('Ledgers', 'busy 3 hold 3'), await launch('Stock', 'busy 3 hold 3')]
    await settled(one, 3); await settled(two, 3)
    // (Its feed can be made quiet, as a link that dropped is: nothing comes, and nothing fails.)
    // (No service worker here: WebKit's page keeps its requests from p.route once one is there.)
    const { ctx, p, errors } = await page(b, kit.url, { ...LIGHT, width: 1440, height: 900, before: (c) => c.addInitScript(() => {
      if (window.ServiceWorkerContainer) ServiceWorkerContainer.prototype.register = () => new Promise(() => {})
      const Real = window.EventSource
      window.__feeds = []
      window.EventSource = class extends Real { constructor(...a) { super(...a); window.__feeds.push(this) } addEventListener(n, fn, o) { super.addEventListener(n, (e) => { if (!window.__quiet || !/events/.test(this.url)) fn(e) }, o) } }
    }) })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    const box = p.locator('.composer textarea'), note = () => p.locator('.composer-stack .comp-note').allInnerTexts().then((x) => x.join(' '), () => '')
    const sending = (r) => /\/api\/agents\/[^/]+\/(queue|prompt|steer)$/.test(new URL(r.url()).pathname) && r.method() === 'POST'
    // (That one's box, not the one before's still there for a moment: what's written goes where it's meant to.)
    const openAt = async (ag, name) => { await openChat(p, ag.paneId); await until(async () => (await box.getAttribute('placeholder').catch(() => '') || '').includes(name), 8000, 50); await seesWorking(p) }
    let how = null
    await p.route((u) => /\/api\/agents\/[^/]+\/(queue|prompt|steer)$/.test(u.pathname), async (r) => {
      if (!sending(r.request()) || !how) return r.continue()
      return how(r)
    })
    const refuse = (ms) => async (r) => { await sleep(ms); await r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'The disk is full.' }) }).catch(() => {}) }
    for (const ag of [one, two]) await kit.api(`/agents/${enc(ag.paneId)}/prompt`, { text: 'Start on it' })

    // Refused once you're on another agent.
    await openAt(one, 'Ledgers')
    how = refuse(2500)
    await sendFrom(p, 'Refused while you were away', { touch: false })
    await openAt(two, 'Stock')
    await box.fill('For Stock')
    await sleep(4000)
    ok((await box.inputValue()) === 'For Stock', 'refused once you\'re on another agent: not put in that one\'s message box', await box.inputValue())
    await openAt(one, 'Ledgers')
    const back = await until(async () => (await box.inputValue()) === 'Refused while you were away' && /disk is full/.test(await note()) && true, 5000, 100)
    ok(!!back, 'it\'s back in its own agent\'s message box, and why it wasn\'t sent is said there', { box: await box.inputValue(), note: await note() })
    await sleep(6500)
    ok(/disk is full/.test(await note()), 'for as long as it\'s in the box', await note())
    await shot(p, `${tag}busy-not-sent-light-1440`)

    // Reloaded with one on its way, and refused then, the chat open with something written.
    await box.fill('')
    ok(!!(await until(async () => !/disk is full/.test(await note()), 3000, 50)), 'and not once it\'s taken out of it', await note())
    let hung = 0
    how = () => { hung++ } // (no answer)
    await sendFrom(p, 'On its way as you reloaded', { touch: false })
    await sendFrom(p, 'And one behind it', { touch: false })
    await until(() => hung, 5000, 50)
    let written = null // (refused only once there's something written in the box, however long the page takes)
    const since = new Promise((r) => { written = r })
    how = (r) => since.then(() => refuse(800)(r))
    await p.reload()
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await openAt(one, 'Ledgers')
    await box.fill('Written since')
    written()
    const again = await until(async () => (await box.inputValue()) === 'On its way as you reloaded\n\nAnd one behind it\n\nWritten since' && /disk is full/.test(await note()) && true, 20000, 100)
    ok(!!again, 'on their way when the page was reloaded, then refused: in front of what\'s written in the open box, in the order they were sent, with why', { box: await box.inputValue(), note: await note() })
    await sleep(600)
    ok((await box.inputValue()).startsWith('On its way'), 'and it stays there', await box.inputValue())

    // No answer for a while: said, on it and what's behind it, and nothing gone.
    await box.fill('')
    await openAt(two, 'Stock')
    await box.fill('')
    let letGo = []
    how = (r) => { letGo.push(r) }
    await sendFrom(p, 'No answer yet', { touch: false })
    await sendFrom(p, 'Behind it', { touch: false })
    const said = await until(async () => { const x = await bubbles(p); return x.length === 2 && x.every((y) => /No answer from your computer yet/.test(y.says)) && x }, 14000, 200)
    ok(!!said, 'no answer for a while: said on the message and on the one behind it, neither said to be queued', said || await bubbles(p))
    await shot(p, `${tag}busy-no-answer-light-1440`)
    how = null
    for (const r of letGo) await r.continue().catch(() => {})
    ok(!!(await until(async () => same(await queueOf(two.paneId), ['No answer yet', 'Behind it']) && same((await bubbles(p)).map((x) => x.text), ['No answer yet', 'Behind it']), 8000, 100)), 'answered, both are held, once each, in order', { computer: await queueOf(two.paneId), chat: await bubbles(p) })

    // Held by your computer, with nothing heard from it since.
    await p.evaluate(() => { window.__quiet = true })
    await sendFrom(p, 'Held while the page hears nothing', { touch: false })
    await until(async () => (await queueOf(two.paneId)).length === 3, 5000, 100)
    await sleep(24000)
    ok((await bubbles(p)).some((x) => x.text === 'Held while the page hears nothing'), 'held by your computer while the page hears nothing from it: still shown, however long', await bubbles(p))
    // (Heard again: the page connects anew, as it does once a link is back.)
    await p.evaluate(() => { window.__quiet = false; for (const f of window.__feeds) if (f.readyState !== 2 && /events/.test(f.url)) f.onerror?.(new Event('error')) })
    ok(!!(await until(async () => { const x = (await bubbles(p)).filter((y) => y.text === 'Held while the page hears nothing'); return x.length === 1 && /Edit/.test(x[0].says) }, 60000, 300)), 'and once it does, there once', { chat: await bubbles(p), computer: await queueOf(two.paneId), feeds: await p.evaluate(async () => { const at = Date.now(), r = await Promise.race([fetch('/api/version').then((x) => x.status), new Promise((y) => setTimeout(y, 5000, 'none in 5 s'))]); return [...window.__feeds.map((f) => [f.url.replace(/^.*\/api/, ''), f.readyState]), r, Date.now() - at] }).catch((e) => e.message) })
    ok(withoutCutOff(errors).length === 0, 'no page errors', withoutCutOff(errors))
    await ctx.close()

    // An agent started again (in another folder): what's held for it goes with it, and so does what a page that
    // still has its old pane sends. One that's closed takes none.
    const three = await launch('Payroll', 'busy 2 3')
    await settled(three, 2)
    const held = await kit.api(`/agents/${enc(three.paneId)}/queue`, { text: 'Held as it moves' })
    await kit.api(`/agents/${enc(three.paneId)}/queue/${held.id}`, { editing: true }, 'PATCH')
    const to = path.join(kit.home, 'payroll')
    fs.mkdirSync(to, { recursive: true })
    const moved = await kit.api(`/agents/${enc(three.paneId)}/folder`, { cwd: to })
    const late = await kit.api(`/agents/${enc(three.paneId)}/queue`, { text: 'Sent to where it was' })
    ok(moved.paneId && moved.paneId !== three.paneId && !!late.id && same(await queueOf(moved.paneId), ['Held as it moves', 'Sent to where it was']) && !(await queueOf(three.paneId)).length, 'an agent moved to another folder has what was held for it, and what a page sends to where it was', { moved, now: await queueOf(moved.paneId), was: await queueOf(three.paneId) })
    const there = await agentOf(moved.paneId)
    await kit.api(`/tabs/${enc(there.tabId)}/close`, {})
    await until(async () => !(await agentOf(moved.paneId)), 8000, 100)
    const no = await kit.api(`/agents/${enc(moved.paneId)}/queue`, { text: 'Too late' }).then((x) => x, (e) => e.message)
    ok(/closed/.test(String(no)), 'one sent to an agent that\'s closed is refused, saying so, not held for nobody', no)
    const undone = await kit.api('/sessions/resume', { kind: 'claude', sessionId: there.sessionId, cwd: to, label: 'Payroll', workspace: 'Billing' })
    ok(!!undone.paneId && same(await queueOf(undone.paneId), ['Held as it moves', 'Sent to where it was']), 'closed and opened again (Undo): what was held for it still is', { undone, now: await queueOf(undone.paneId) })
    for (const ag of [one, two]) release(ag)
  }

  // ---------- Bridge AI stopped as one was being typed in ----------
  {
    // Two a phone sent and never heard back about, so it sends them again under the same ids: one that had gone
    // in (it's in Claude Code's log), and one that hadn't.
    await kit.api('/settings', { keepAgents: true }, 'PATCH')
    const ag = await launch('Quotes', 'busy 1')
    await settled(ag, 1)
    const say = (text, cid) => kit.api(`/agents/${enc(ag.paneId)}/prompt`, { text, cid })
    const at = Date.now()
    await say('It went in', 'cut-1')
    await wentIn(ag, ['It went in'])
    const file = path.join(kit.data, 'cache', 'sent-once.json')
    // (And one covered before its Enter, still held, that you've sent from its box since: queue.js put.)
    await kit.restart(() => {
      fs.writeFileSync(file, JSON.stringify([['cut-1', at, { going: at }], ['cut-2', at, { going: Date.now() - 20000 }]]))
      const now = new Date(at).toISOString()
      fs.writeFileSync(path.join(kit.data, 'cache', 'queue.json'), JSON.stringify({ [ag.paneId]: [{ id: 'covered-1', text: 'It went in', at: now, why: 'its input box isn\'t showing', since: now, put: { at, n: 10 } }] }))
    }, { keep: true })
    await until(async () => ['done', 'idle'].includes((await agentOf(ag.paneId))?.status), 40000, 300)
    await say('It went in', 'cut-1'); await say('It never came', 'cut-2')
    const back = await until(async () => { const l = (await kit.api('/fleet')).queue?.[ag.paneId] || []; return l.length === 1 && l[0].failed && l[0] }, 30000, 300)
    await sleep(4000)
    const texts = () => got(ag.sessionId).map((x) => x.text).slice(1)
    ok(back?.text === 'It never came' && /^Bridge AI couldn't see this go in to Claude Code, so it may have it\. Look in its Chat and its Terminal tab, and send it again if it isn't there\.$/.test(back.failed) && same(texts(), ['It went in']), 'stopped as it was typing them in: one the agent\'s log has isn\'t typed in again (nor one it had covered, sent from its box since), and the other comes back, saying so', { back, got: texts(), queue: await queueOf(ag.paneId) })
    if (back) await kit.api(`/agents/${enc(ag.paneId)}/queue/${back.id}`, { now: true }, 'PATCH')
    ok(same((await wentIn(ag, ['It never came'])).map((x) => x.text).slice(1), ['It went in', 'It never came']), 'and goes in, once, when you send it again', texts())
    await kit.api('/settings', { keepAgents: false }, 'PATCH')
  }

  // ---------- Closed as one was going in, or with one left in its box ----------
  {
    // (In the line as Bridge AI keeps them: server/queue.js typed, put and handed. The first is being changed, so
    // none moves on before its agent is closed.)
    await kit.api('/settings', { keepAgents: true }, 'PATCH')
    kit.program('goose', "process.stdout.write('goose is ready\\n> '); process.stdin.resume(); setInterval(() => {}, 1e6)")
    await kit.api('/agents/catalog?again=1').catch(() => {})
    const ag = await launch('Postage', 'busy 1'), g = await kit.api('/agents/launch', { kind: 'goose', cwd: path.join(kit.home, 'billing'), label: 'Stamps', newSpace: 'Stamps' })
    await settled(ag, 1)
    const at = Date.now(), now = new Date(at).toISOString(), had = ['Went in as it closed', 'Sent from its box by hand']
    for (const m of had) { await kit.api(`/agents/${enc(ag.paneId)}/prompt`, { text: m }); await wentIn(ag, [m]) }
    const one = (id, text, more = {}) => ({ id, text, at: now, origin: 'page', ...more })
    await kit.restart(() => fs.writeFileSync(path.join(kit.data, 'cache', 'queue.json'), JSON.stringify({
      [ag.paneId]: [
        one('went', had[0], { typed: at, editing: new Date(at + 3600e3).toISOString() }), one('by-hand', had[1], { why: 'its input box isn\'t showing', since: now, put: { at, n: 25 } }),
        one('half', 'Stopped part way', { typed: at }), one('covered', 'Covered before its Enter', { why: 'its input box isn\'t showing', since: now, put: { at, n: 24 } }),
        { id: 'program', text: 'A program wrote this', at: now, typed: at }, one('next', 'Not its turn yet'),
      ],
      [g.paneId]: [one('left', 'Left in its box', { handed: true, told: true, failed: 'A question came up as this was typed in.', since: now })],
    })), { keep: true })
    const both = await until(async () => { const l = [await agentOf(ag.paneId), await agentOf(g.paneId)]; return l.every((a) => a && !a.reopening && a.tabId) && l }, 40000, 300)
    const held = [await queueOf(ag.paneId), await queueOf(g.paneId)].map((x) => x.length)
    for (const a of both || []) await kit.api(`/tabs/${enc(a.tabId)}/close`, {})
    const over = await until(async () => { const l = [await queueOf(ag.paneId), await queueOf(g.paneId)]; return !l.flat().length && l }, 60000, 300)
    ok(!!both && same(held, [6, 1]) && !!over, 'closed with some of them part way in: nothing\'s held for either agent any more', { both: both?.length, held, over })
    const told = notes().filter((n) => /Postage|Stamps/.test(n.title)).map((n) => [n.title, n.body]).sort()
    ok(same(told, [
      ['3 messages to Postage weren\'t sent', 'It was closed as one of them was going in, so it may have had that one. Open it again from History: they are in its message box.'],
      ['A message to Stamps wasn\'t sent', 'It was closed first. It can\'t be opened again, so the message is in the box where you start an agent.'],
    ]), 'a notification for each says so, once, counting only those that didn\'t go in, and that it may have had one of them', told)
    const you = asPerson(kit), back = await kit.api('/sessions/resume', { kind: 'claude', sessionId: ag.sessionId, cwd: path.join(kit.home, 'billing'), label: 'Postage' })
    const list = async (pane) => (await you('/not-sent', { ...(pane ? { pane } : {}), by: 'this page' })).list.map((x) => [x.text, !!x.maybe, x.id])
    const start = await list()
    ok(same(start.map((x) => x.slice(0, 2)), [['Left in its box', false]]), 'one left in the box of an agent that can\'t be opened again is in the box where you start one', start)
    await you('/not-sent', { got: start.map((x) => x[2]) })
    const { ctx, p, errors } = await phone_(DARK, 390)
    await openChat(p, back.paneId)
    const inIt = () => p.evaluate(() => ({ text: document.querySelector('.composer textarea')?.value, says: [...document.querySelectorAll('.comp-note')].map((e) => e.innerText.trim()).filter(Boolean), whole: document.documentElement.scrollWidth <= innerWidth + 1 }))
    const want = 'Stopped part way\n\nCovered before its Enter\n\nNot its turn yet', box = await until(async () => { const x = await inIt(); return x.text === want && x.says.length && x }, 20000, 200) || await inIt()
    ok(box.text === want && box.whole && same(box.says, ['Postage was closed as one of these was going in, so it may have had it. Check before you send them again.']), 'opened again, its message box has those that didn\'t go in, in order, and says it may have had one; not the two its log has, however they went in, nor a program\'s', box)
    await sleep(400)
    await shot(p, `${tag}busy-may-have-had-phone-dark-390`)
    ok(errors.length === 0, 'and no page errors', errors)
    await ctx.close()
    await sleep(6000)
    const texts = got(ag.sessionId).map((x) => x.text).slice(1)
    ok(same(texts, had) && !(await queueOf(back.paneId)).length && !(await list(back.paneId)).length, 'and none of them goes in by itself as well, nor any twice', { texts, queue: await queueOf(back.paneId) })
    await kit.api('/settings', { keepAgents: false }, 'PATCH')

    // Handed off to another agent: what the handover gives that one isn't the closed one's to have back as well.
    const from = await launch('Parcels', 'busy 1'), P = enc(from.paneId), long = `Then the long one: ${'every parcel of March, by its number. '.repeat(14)}`.trim()
    await settled(from, 1)
    for (const text of ['Weigh the parcels', long]) { const x = await you(`/agents/${P}/queue`, { text }); await you(`/agents/${P}/queue/${x.id}`, { editing: true }, 'PATCH') }
    const { text: gives } = await kit.api(`/agents/${P}/handoff/preview?to=goose`)
    const to = await kit.api(`/agents/${P}/handoff`, { to: 'goose' })
    ok(!!to.paneId && to.closed && /> Weigh the parcels/.test(gives) && !gives.includes(long) && !!(await until(async () => !(await queueOf(from.paneId)).length, 60000, 300)), 'handed off: the handover has the first message queued for it, and the start of a long one', { to, gives: String(gives).slice(-900) })
    const after = await kit.api('/sessions/resume', { kind: 'claude', sessionId: from.sessionId, cwd: path.join(kit.home, 'billing'), label: 'Parcels' })
    const rest = await until(async () => { const l = await list(after.paneId); return l.length && l }, 20000, 300) || []
    ok(same(rest.map((x) => x[0]), [long]) && notes().filter((n) => /to Parcels/.test(n.title)).map((n) => n.title).join() === 'A message to Parcels wasn\'t sent', 'and only the one it hasn\'t whole is back in the closed one\'s message box', { rest, told: notes().map((n) => n.title) })
    await you('/not-sent', { got: rest.map((x) => x[2]) })
  }

  // ---------- Held for an agent that's closed for good ----------
  {
    // Asked to hold (as one being changed does), so it's still there as the agent closes, and gone from the queue.
    const letGo = (ag) => until(async () => !(await agentOf(ag.paneId)) && !(await queueOf(ag.paneId)).length, 60000, 300)
    const boxOf = (p) => p.evaluate(() => ({ text: document.querySelector('.composer textarea')?.value, says: [...document.querySelectorAll('.composer-stack .comp-note, .comp-note')].map((e) => e.innerText.trim()).filter(Boolean) }))
    const whole = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
    const history = async (p, phone) => {
      if (phone) {
        await p.locator('.search-btn').click({ timeout: 20000 })
        await p.locator('.palette input').fill('Search history')
        await p.locator('.pal-item[data-id="a:history"]').click()
      } else await p.keyboard.press('ControlOrMeta+Shift+KeyF')
    }
    for (const [look, phone, name] of [[LIGHT, false, 'Invoices'], [DARK, true, 'Statements']]) {
      const at = phone ? 'phone dark' : 'desktop light'
      const ag = await launch(name, 'busy 3 hold 3')
      await settled(ag, 3)
      const { ctx, p, errors } = phone ? await phone_(look, 390) : await page(b, kit.url, { ...look, width: 1440, height: 900 })
      await openChat(p, ag.paneId)
      await kit.api(`/agents/${enc(ag.paneId)}/prompt`, { text: `Start on the ${name.toLowerCase()}` })
      await seesWorking(p)
      const msgs = ['Check the March ones first', 'Then the totals:\nboth currencies']
      for (const m of msgs) await sendFrom(p, m, { touch: phone })
      ok(!!(await until(async () => same(await queueOf(ag.paneId), msgs), 8000, 100)), `${at}: two messages held for an agent at work`, await queueOf(ag.paneId))
      const was = await agentOf(ag.paneId)
      let asked = ''
      if (!phone) {
        // Closed in Bridge AI: what waits for it is said first.
        p.once('dialog', (d) => { asked = d.message(); d.accept() })
        const row = p.locator('.tab-row', { hasText: name }).first()
        await row.hover()
        await row.locator('.tab-act').last().click()
        await p.locator('.menu button, [role="menuitem"]', { hasText: 'Close tab' }).first().click()
        ok(/2 messages still wait to be sent\. They won't be once this is closed: they're there when you open the agent again\./.test(asked), `${at}: closing it says two messages wait, and where they'll be`, asked)
      } else await kit.api(`/tabs/${enc(was.tabId)}/close`, {})
      ok(!!(await letGo(ag)), `${at}: closed for good, nothing's held for it any more`, await queueOf(ag.paneId))
      const told = notes().filter((n) => n.title.includes(name))
      if (!phone) ok(!told.length, `${at}: said as it was closed, so no notification says it again`, told)
      else ok(told.length === 1 && told[0].title === `2 messages to ${name} weren't sent` && told[0].body === 'It was closed first. Open it again from History: they are in its message box.', `${at}: closed somewhere else: a notification says they weren't sent, why, and where they are`, told)
      await history(p, phone)
      const row = p.locator('.modal.history .hist-item', { hasText: name }).first()
      const said = await until(async () => /2 messages were never sent\. They're in the message box when you open this again\./.test(await row.innerText().catch(() => '')), 12000, 200)
      ok(!!said && await whole(p), `${at}: its row in History says so`, await row.innerText().catch(() => ''))
      await sleep(400)
      await shot(p, `${tag}busy-not-sent-history-${phone ? 'phone-dark-390' : 'light-1440'}`)
      await row.locator('button', { hasText: 'Resume' }).click()
      const again = await until(async () => ((await kit.api('/fleet')).agents || []).find((a) => a.sessionId === ag.sessionId && a.paneId !== ag.paneId), 30000, 300)
      const box = await until(async () => { const x = await boxOf(p); return x.text === msgs.join('\n\n') && x }, 20000, 200) || await boxOf(p)
      ok(!!again && box.text === msgs.join('\n\n') && box.says.includes(`Not sent: ${name} was closed before it could go in.`), `${at}: opened again, both are in its message box, in order, with why`, { box, again: again?.paneId })
      ok(await whole(p), `${at}: nothing wider than the screen`)
      await sleep(400)
      await shot(p, `${tag}busy-not-sent-box-${phone ? 'phone-dark-390' : 'light-1440'}`)
      ok(!!(await until(async () => !(await agentOf(again.paneId))?.notSent, 8000, 200)) && !got(ag.sessionId).some((x) => msgs.includes(x.text)), `${at}: your computer lets go of them then, and none went to the agent by itself`, { left: (await agentOf(again.paneId))?.notSent, got: got(ag.sessionId) })
      // Another page now has nothing to put back.
      const late = await page(b, kit.url, { ...look, width: 1440, height: 900 })
      await openChat(late.p, again.paneId)
      await sleep(1500)
      ok((await boxOf(late.p)).text === '', `${at}: and they're in one box, not in every window's`, await boxOf(late.p))
      await late.ctx.close()
      ok(errors.length === 0, `${at}: no page errors`, errors)
      await ctx.close()
    }

    // One that can't be opened again (Goose has no way back to a conversation): the box a new one is started from.
    kit.program('goose', "process.stdout.write('goose is ready\\n> '); process.stdin.resume(); setInterval(() => {}, 1e6)")
    await kit.api('/agents/catalog?again=1').catch(() => {})
    const { ctx, p, errors } = await page(b, kit.url, { ...LIGHT, width: 1440, height: 900 })
    const g = await kit.api('/agents/launch', { kind: 'goose', cwd: path.join(kit.home, 'billing'), label: 'Ledger notes', newSpace: 'Notes' })
    const there = await until(() => agentOf(g.paneId), 20000, 300)
    ok(there?.reopens === false, 'an agent that can\'t be opened again once it\'s closed', there)
    // (From the page, as its message box sends it: held as one being changed is.)
    const held = await p.evaluate(async (pane) => {
      const call = (path, method, body) => fetch(`/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())
      const x = await call(`/agents/${encodeURIComponent(pane)}/queue`, 'POST', { text: 'Sort the ledger notes by month' })
      await call(`/agents/${encodeURIComponent(pane)}/queue/${x.id}`, 'PATCH', { editing: true })
      return x
    }, g.paneId)
    // And one a program sent, with the key: not yours to have back.
    await kit.api(`/agents/${enc(g.paneId)}/queue`, { text: 'From a program' })
    ok(!!held.id && (await queueOf(g.paneId)).length === 2, 'a message held for it, and one from a program', { held, now: await queueOf(g.paneId) })
    await kit.api(`/tabs/${enc(there.tabId)}/close`, {})
    ok(!!(await letGo({ paneId: g.paneId })), 'closed for good, nothing\'s held for it any more', await queueOf(g.paneId))
    const told = notes().filter((n) => n.title.includes('Ledger notes'))
    ok(told.length === 1 && told[0].title === 'A message to Ledger notes wasn\'t sent' && /It can't be opened again, so the message is in the box where you start an agent\./.test(told[0].body), 'a notification says so, and where yours is', told)
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:new' } })))
    const startBox = () => p.evaluate(() => ({ text: [...document.querySelectorAll('textarea[data-composer="new"]')].find((e) => e.getClientRects().length)?.value, says: [...document.querySelectorAll('.comp-note')].filter((e) => e.getClientRects().length).map((e) => e.innerText.trim()) }))
    const start = await until(async () => { const x = await startBox(); return x.text && x.says.length && x }, 10000, 200) || await startBox()
    ok(start.text === 'Sort the ledger notes by month' && start.says.includes('Not sent: Ledger notes was closed before it could go in.'), 'it\'s in the box a new agent is started from, with why, and the program\'s isn\'t', start)
    await sleep(400)
    await shot(p, `${tag}busy-not-sent-start-light-1440`)
    ok(!!(await until(async () => !(await kit.api('/fleet')).notSent, 8000, 200)), 'and your computer lets go of it then')
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  }

  // ---------- What a send says, by the computer's answer: "Queued for" a busy agent, "Sent to" a free one ----------
  {
    const busyOne = await launch('Receipts', 'busy 2 25 3')
    const freeOne = await launch('Fees', 'busy 2 3')
    for (const text of ['Note the receipt totals.', 'Note the fees.']) await kit.api('/dictations', { text, ms: 900 })
    // The page first: on a slow computer it can take longer to open than the agent's turn lasts.
    const { ctx, p, errors } = await page(b, kit.url, { ...LIGHT, width: 1440, height: 900 })
    // Dictations, a tab of Meetings.
    await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).first().click()
    await p.locator('.mt-view .pane-head .seg button[data-kind="dictations"]').click({ timeout: 20000 })
    const v = p.locator('.dc-view')
    await v.waitFor({ timeout: 20000 })
    await until(async () => (await v.locator('.dc-row').count()) >= 2, 10000, 100)
    // Each agent as the menu names it (on Windows the stand-in goes by its terminal's title).
    const sendTo = async (text, pane) => {
      const row = v.locator('.dc-row', { hasText: text }).first()
      if (!(await row.locator('button', { hasText: 'Send to an agent' }).count())) await row.locator('.dc-head').click()
      await row.locator('button', { hasText: 'Send to an agent' }).click()
      const pick = row.locator(`.dc-menu button[data-pane="${pane}"]`)
      const name = (await pick.innerText()).trim()
      await pick.click()
      return name
    }
    const toast = (want) => until(async () => { const x = await p.locator('.dc-toast').innerText().catch(() => ''); return x.includes(want) && x }, 8000, 50)
    await settled(busyOne, 2)
    await settled(freeOne, 2)
    await kit.api(`/agents/${enc(busyOne.paneId)}/prompt`, { text: 'Start on the receipts' })
    ok(!!(await working(busyOne)), 'Receipts is at work', await agentOf(busyOne.paneId))
    const busyName = await sendTo('Note the receipt totals', busyOne.paneId)
    const first = await toast(`Queued for ${busyName}, next in line`)
    ok(!!first && !/Sent to/.test(first), 'Dictations, to a busy agent: "Queued for" it, next in line (your computer held it), not "Sent to"', first || { busyName, toast: await p.locator('.dc-toast').innerText().catch(() => ''), status: (await agentOf(busyOne.paneId))?.status })
    await sleep(300) // the toast fades in
    await shot(p, `${tag}busy-queued-for-toast-light-1440`)
    await sendTo('Note the fees', busyOne.paneId)
    ok(!!(await toast(`Queued for ${busyName}, number 2 in line`)), 'a second one: number 2 in line', await p.locator('.dc-toast').innerText().catch(() => ''))
    ok(same(await queueOf(busyOne.paneId), ['Note the receipt totals.', 'Note the fees.']), 'both held for it, in order', await queueOf(busyOne.paneId))
    const freeName = await sendTo('Note the fees', freeOne.paneId)
    const sent = await toast(`Sent to ${freeName}`)
    ok(!!sent && !/Queued/.test(sent), 'to one that\'s free: "Sent to" it', sent || await p.locator('.dc-toast').innerText().catch(() => ''))
    ok(!!(await until(() => got(freeOne.sessionId).some((x) => x.text === 'Note the fees.'), 10000, 300)), 'and it went in', got(freeOne.sessionId))
    await shot(p, `${tag}busy-queued-for-dictations-light-1440`)
    ok(errors.length === 0, 'Dictations: no page errors', errors)
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
