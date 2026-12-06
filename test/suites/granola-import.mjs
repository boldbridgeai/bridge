// Bring In From Granola (server/granola.js), with a stand-in Granola (stand-ins/granola.mjs: its MCP
// server and its sign-in), never the real one, and a stand-in for the browser this computer opens
// (stand-ins/open.cjs: what it was asked to open goes in opened.log, and the test follows it as a
// browser would). In the browser named by BRIDGE_TEST_BROWSER.
//   Signing in: Sign In opens Granola's sign-in in the browser on this computer, found from the MCP
//   server's 401 (its protected resource, then its authorization server), Bridge AI registered as an
//   app; the browser sent back to this computer with a code that only this sign-in's PKCE verifier
//   turns into tokens; kept sealed, never in plain text (no token, no JSON in the file), readable by
//   you only; who's signed in, from Granola. Turned down in the browser: said. A sign-in from an old
//   link: refused.
//   Bringing in: every meeting, a page at a time (23 in pages of 4), read ten at a time; each one a
//   meeting here with its title, date, who was there (as names), your notes and Granola's summary,
//   its transcript (in pieces, You for Me, the others by name, at their times) and Open in Granola.
//   One Granola doesn't send: said, by name, and the rest come. Again: nothing doubled, what's here
//   skipped. More added in Granola and a limit reached after ten: stopped, saying so and how many,
//   then Bring In carries on with the rest; a limit that lifts in a second, waited out. Bridge AI
//   closing in the middle: said, and carried on. A sign-in that ended (refreshed by itself), and one
//   turned down: said, signed out. A free plan without transcripts: said once, the meetings come
//   without them. search_meetings where list_meetings isn't offered; answers as JSON too.
//   The page: Meetings › ⋯ › Bring In From Granola, signed out (what's read, kept here), signing in,
//   signed in, bringing in and done with the one that failed, on a computer (light) and a 390 px
//   phone (dark) with nothing too small to tap, off the screen or covered; an imported meeting's page.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import net from 'node:net'
import { startKit, startGranola, checks, until, sleep, browser, page, shot, phoneFaults, noServiceWorker, ROOT, TEST, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('granola-import')
const DAY = 864e5
const NOW = Date.now()
const g = await startGranola('granola-import')
const kit = await startKit('granola-import', { config: { name: 'Sam Tester' }, env: () => ({ BRIDGE_GRANOLA_MCP: g.mcp, BRIDGE_GRANOLA_PACE_MS: '0' }) })
// The browser this computer would open: a stand-in that writes down what it was asked to open.
const opener = fs.readFileSync(path.join(TEST, 'stand-ins', 'open.cjs'), 'utf8')
kit.program('open', opener)
kit.program('xdg-open', opener)
const openedLog = path.join(kit.bin, 'opened.log')
const opened = () => { try { return fs.readFileSync(openedLog, 'utf8').split('\n').filter(Boolean) } catch { return [] } }
const api = kit.api
const err = (p, body, method) => api(p, body, method).then(() => null, (e) => e)
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const dirOf = (id) => path.join(kit.data, 'meetings', id)
const read = (id, f) => { try { return fs.readFileSync(path.join(dirOf(id), f), 'utf8') } catch { return null } }
// A browser signing in: Granola's sign-in followed to where it sends the browser back.
async function browse(url) {
  const r = await fetch(url, { redirect: 'manual' })
  const back = r.headers.get('location')
  if (!back) return { status: r.status, text: await r.text() }
  const r2 = await fetch(back)
  return { status: r2.status, text: await r2.text(), back }
}
const ended = (ms = 30000) => until(async () => { const s = await api('/granola'); return !s.running && !['listing', 'bringing'].includes(s.import.state) ? s : null }, ms, 200)
const fromGranola = async () => (await api('/meetings')).meetings.filter((m) => m.imported?.app === 'Granola')

// Granola's meetings: 23, a day apart, each with people, notes, a summary and a transcript.
const meeting = (n, more = {}) => ({
  id: `not_${String(n).padStart(3, '0')}`,
  title: n === 1 ? 'Pricing review with Acme' : `Weekly sync ${n}`,
  date: new Date(NOW - n * DAY).toISOString(),
  attendees: [{ name: 'Sam Tester', email: 'sam@example.com' }, { name: 'Dana Whit', email: 'dana@example.org' }],
  notes: n === 1 ? '- pricing first\n- ask about the pilot' : `My note ${n}`,
  summary: n === 1 ? '## Decisions\n- Pilot starts in March\n\n## Action items\n- [ ] Send the pricing sheet' : `Summary ${n}`,
  url: `https://notes.granola.ai/d/not_${n}`,
  transcript: n === 1
    ? [[5, 'Me', 'Thanks for making the time today.'], [9, 'Dana Whit', 'Happy to. Shall we start with pricing?'], [16, 'Me', 'Yes, the pilot first and then the full plan.'], [24, 'Dana Whit', 'The pilot would start in March with two teams.'], [33, 'Me', 'Great, I will send the pricing sheet after this.']]
    : [[3, 'Me', `Hello from meeting ${n}.`], [8, 'Dana Whit', 'Sounds good.']],
  ...more,
})
const first = Array.from({ length: 23 }, (_, i) => meeting(i + 1))

let ONE = null // the pricing review, once it's here
try {
  await api('/setup', { name: 'Sam Tester' })
  await g.setup({ meetings: first, page: 4 })

  // ---------- Signing in ----------
  await part('signing in', async () => {
    const s0 = await api('/granola')
    ok(!s0.signedIn && !s0.signingIn && s0.import.state === 'idle' && s0.here === 0, 'signed out to start with, nothing brought in', s0)
    const nope = await err('/granola/import', {})
    ok(!!nope && /Sign in to Granola first/.test(nope.message), 'Bring In before signing in says to sign in first', nope?.message)
    const s1 = await api('/granola/sign-in', {})
    const url = s1.signingIn?.url || ''
    ok(url.startsWith(`${g.url}/authorize?`) && /code_challenge_method=S256/.test(url) && /code_challenge=[\w-]{43}/.test(url) && url.includes(`resource=${encodeURIComponent(g.mcp)}`) && /redirect_uri=http%3A%2F%2F127\.0\.0\.1%3A\d+%2Fcallback/.test(url), 'Sign In: Granola\'s sign-in, found from its MCP server, with PKCE (S256), the MCP server as the resource and a way back to this computer only', url)
    if (!IS_WIN) ok(!!(await until(() => opened().includes(url), 5000, 100)), 'opened in the browser on this computer', opened())
    const st = await g.state()
    ok(st.clients === 1, 'Bridge AI registered itself with Granola\'s sign-in (dynamic client registration)', st)
    const wrongState = await fetch(url.replace(/state=[^&]+/, 'state=nope'), { redirect: 'manual' })
    const back = new URL(wrongState.headers.get('location'))
    const r0 = await fetch(back.href)
    ok(r0.status === 400 && /out of date/.test(await r0.text()) && !!(await api('/granola')).signingIn, 'a way back with another sign-in\'s state is refused, and the sign-in still waits')
    const b = await browse(url)
    ok(b.status === 200 && /Signed in to Granola/.test(b.text), 'the browser, sent back to this computer, says it\'s signed in', b)
    const s2 = await until(async () => { const s = await api('/granola'); return s.signedIn && s.account?.email ? s : null }, 10000, 200)
    ok(!!s2 && !s2.signingIn && s2.account.email === 'sam@example.com' && s2.account.workspace === 'Acme', 'signed in, as Granola says: the account and its workspace', s2)
    const again = await fetch(b.back)
    ok(again.status === 404 || again.status >= 400 || !again.ok, 'the way back works once: the page this computer listened on is gone')
    const file = path.join(kit.data, 'granola', 'sign-in.bin')
    const raw = fs.readFileSync(file)
    const tokens = [...(await g.state()).calls].length >= 0 ? raw.toString('latin1') : ''
    let parses = true
    try { JSON.parse(raw.toString('utf8')) } catch { parses = false }
    ok(!/at_[\w-]{10,}|rt_[\w-]{10,}|access|refresh/.test(tokens) && !parses && raw.subarray(0, 5).toString() === 'BSIG1', 'the tokens are kept sealed with the app\'s key, never in plain text', raw.subarray(0, 40).toString('latin1'))
    if (!IS_WIN) ok((fs.statSync(file).mode & 0o077) === 0, 'readable by you only', (fs.statSync(file).mode & 0o777).toString(8))
    const pageText = JSON.stringify(await api('/granola'))
    ok(!/at_[\w-]{10,}|rt_[\w-]{10,}/.test(pageText), 'no token is ever sent to the page')
  })

  // ---------- What a sign-in in Granola's place can't do ----------
  // The way back's page: what it's told is shown as words, and the page may run nothing. Metadata that
  // isn't Granola's own, a way back from another issuer (or naming none where Granola says it sends
  // one), and a token endpoint that sends the request on elsewhere: each refused, nothing taken. Two
  // sign-ins at once: one, on one page listened on, gone once it's put away.
  await part('what a sign-in in Granola\'s place can\'t do', async () => {
    const tokens0 = (await g.state()).tokens
    await g.setup({ deny: true, denyText: '<img src=x onerror="alert(1)"><script>alert(2)</script>' })
    let st = await api('/granola/sign-in', {})
    let r = await fetch(st.signingIn.url, { redirect: 'manual' })
    r = await fetch(r.headers.get('location'))
    const html = await r.text()
    ok(!/<img|<script/i.test(html) && /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;&lt;script&gt;/.test(html), 'the way back\'s page shows what it\'s told as words, never as part of the page', html.slice(0, 400))
    ok(r.headers.get('content-security-policy') === "default-src 'none'; style-src 'unsafe-inline'" && r.headers.get('x-content-type-options') === 'nosniff', 'and may run nothing, load nothing and send nothing', [r.headers.get('content-security-policy'), r.headers.get('x-content-type-options')])
    await g.setup({ deny: false, denyText: 'The user said no' })
    for (const [what, set, said] of [['another issuer on the way back', { wrongIss: true }, /somewhere other than Granola/], ['no issuer on the way back, where Granola says it sends one', { noIss: true }, /somewhere other than Granola/], ['a token endpoint sending the request on elsewhere', { redirectToken: true }, /didn't finish/]]) {
      await g.setup(set)
      st = await api('/granola/sign-in', {})
      await browse(st.signingIn.url)
      const s1 = await until(async () => { const x = await api('/granola'); return x.signInError ? x : null }, 8000, 150)
      const gs = await g.state()
      ok(!!s1 && said.test(s1.signInError) && gs.tokens === tokens0 && !gs.stolen.length, `${what}: refused, and no token taken or sent anywhere else`, { err: s1?.signInError, tokens: gs.tokens, stolen: gs.stolen })
      await g.setup({ wrongIss: false, noIss: false, redirectToken: false })
    }
    for (const [what, set, said] of [['metadata naming another issuer than its own', { foreignIssuer: true }, /sign-in couldn't be found/], ['a protected resource that isn\'t the MCP server', { foreignResource: true }, /didn't say where its sign-in is, for itself/]]) {
      await g.setup(set)
      const e = await err('/granola/sign-in', {})
      ok(!!e && said.test(e.message) && !(await api('/granola')).signingIn, `${what}: refused before anything opens`, e?.message)
      await g.setup({ foreignIssuer: false, foreignResource: false })
    }
    const [a, b2] = await Promise.all([api('/granola/sign-in', {}), api('/granola/sign-in', {})])
    const port = new URL(new URL(a.signingIn.url).searchParams.get('redirect_uri')).port
    ok(a.signingIn.url === b2.signingIn.url, 'two sign-ins at once are one: one page listened on', [a.signingIn.url === b2.signingIn.url])
    await api('/granola/sign-in/cancel', {})
    // (A new connection refused: nothing listens, whatever connections from before linger a moment.)
    const gone = await new Promise((r) => { const c = net.connect(Number(port), '127.0.0.1'); c.on('connect', () => { c.destroy(); r(false) }); c.on('error', () => r(true)) })
    ok(gone, 'and once it\'s put away, nothing listens on this computer for it any more', port)
  })

  // ---------- Bringing in ----------
  await part('bringing in', async () => {
    await g.gone({ id: 'not_007' })
    const s0 = await api('/granola/import', {})
    ok(s0.running && ['listing', 'bringing'].includes(s0.import.state), 'Bring In starts, and says how it\'s going', s0.import)
    const s = await ended()
    ok(!!s && s.import.state === 'done' && s.import.found === 23 && s.import.done === 22 && s.import.skipped === 0, 'every meeting found, a page at a time, and brought in', s?.import)
    ok(s?.import.failed.length === 1 && s.import.failed[0].title === 'Weekly sync 7' && /didn't send it/.test(s.import.failed[0].why), 'the one Granola didn\'t send is said, by name', s?.import.failed)
    const calls = (await g.state()).calls
    const lists = calls.filter((c) => c.tool === 'list_meetings')
    ok(lists.length === 6 && lists.every((c) => c.args.time_range === 'custom' && c.args.from_date === '2000-01-01') && lists.slice(1).every((c) => /^c\d+$/.test(c.args.cursor)), 'listed in pages (23 in pages of 4), its whole history, each page from the last one\'s cursor', lists.map((c) => c.args))
    const reads = calls.filter((c) => c.tool === 'get_meetings')
    ok(reads.length === 3 && reads.every((c) => c.args.meeting_ids.length <= 10), 'read ten at a time', reads.map((c) => c.args.meeting_ids.length))
    const tx = calls.filter((c) => c.tool === 'get_meeting_transcript' && c.args.meeting_id === 'not_001')
    ok(tx.length >= 2 && tx.some((c) => c.args.offset > 0), 'a long transcript comes in pieces, each from where the last stopped', tx.map((c) => c.args))
    const mine = await fromGranola()
    ok(mine.length === 22 && s.here === 22, 'each one a meeting here', mine.length)
    ONE = mine.find((m) => m.imported.id === 'not_001')
    const m = ONE && await api(`/meetings/${ONE.id}`)
    ok(!!m && m.title === 'Pricing review with Acme' && m.startedAt === first[0].date && m.status === 'done' && m.event?.attendees?.join() === 'Sam Tester,Dana Whit', 'its title, when it was, and who was there (as names)', m && { title: m.title, startedAt: m.startedAt, attendees: m.event?.attendees })
    ok(read(ONE.id, 'notes.md') === '- pricing first\n- ask about the pilot\n' && /Pilot starts in March/.test(m.summary || '') && m.summaryFrom === 'Granola', 'your notes as your notes, and Granola\'s as its summary, marked as Granola\'s', { notes: read(ONE.id, 'notes.md'), summary: m.summary, from: m.summaryFrom })
    const lines = m.transcript
    ok(lines.length === 5 && lines[0].src === 'you' && lines[1].src === 'them' && lines[1].name === 'Dana Whit' && lines[0].t0 === 5 && lines[3].t0 === 24 && lines[4].text === 'Great, I will send the pricing sheet after this.', 'its transcript: you for Me, the others by name, each at its time', lines.map((l) => [l.src, l.name, l.t0, l.text]))
    ok((m.links || []).some((l) => l.url === 'https://notes.granola.ai/d/not_1' && l.name === 'Open in Granola') && m.imported.url === 'https://notes.granola.ai/d/not_1', 'and a link back to it in Granola', m.links)
    ok(!fs.existsSync(path.join(kit.home, 'Meeting notes')) || !fs.readdirSync(path.join(kit.home, 'Meeting notes'), { recursive: true }).some((f) => /Pricing review/.test(f)), 'not saved to your notes folder by itself as it comes in')
  })

  await part('again', async () => {
    const before = (await api('/meetings')).meetings.length
    const lists0 = (await g.state()).calls.filter((c) => c.tool === 'list_meetings').length
    // (Two at once: one Bring In, listing once.)
    await Promise.all([api('/granola/import', {}), api('/granola/import', {})])
    const s = await ended()
    ok((await g.state()).calls.filter((c) => c.tool === 'list_meetings').length - lists0 === 6, 'Bring In twice at once is one Bring In', (await g.state()).calls.filter((c) => c.tool === 'list_meetings').length - lists0)
    ok(!!s && s.import.state === 'done' && s.import.found === 23 && s.import.skipped === 22 && s.import.done === 0 && (await api('/meetings')).meetings.length === before, 'Bring In again: what\'s here is skipped, nothing doubled', s?.import)
  })

  await part('a limit, then carrying on', async () => {
    await g.setup({ meetings: [...first, ...Array.from({ length: 12 }, (_, i) => meeting(40 + i))] })
    await g.limit({ after: 1 })
    await api('/granola/import', {})
    const s = await ended()
    ok(!!s && s.import.state === 'stopped' && s.import.why === 'limit' && s.import.done === 10 && /limit/i.test(s.import.error) && /10 brought in/.test(s.import.error) && /carries on/.test(s.import.error), 'a limit reached after ten: stopped, saying so, how many came and that Bring In carries on', s?.import)
    await g.limit({ after: null })
    await api('/granola/import', {})
    const s2 = await ended()
    const all = await fromGranola()
    // (The rest: the two new ones left, and the one Granola didn't send before, which it does now.)
    ok(!!s2 && s2.import.state === 'done' && s2.import.done === 3 && all.length === 35 && new Set(all.map((x) => x.imported.id)).size === 35, 'Bring In again carries on with the rest, the one that failed before too: none doubled', { import: s2?.import, n: all.length })
    await g.setup({ meetings: [...first, ...Array.from({ length: 12 }, (_, i) => meeting(40 + i)), meeting(60)] })
    await g.limit({ after: 0, retryAfter: 1, times: 1 })
    await api('/granola/import', {})
    const s3 = await ended()
    ok(!!s3 && s3.import.state === 'done' && s3.import.done === 1, 'a limit Granola says lifts in a second is waited out', s3?.import)
    await g.limit({ after: null })
  })

  await part('closing in the middle', async () => {
    await g.setup({ meetings: [...first, ...Array.from({ length: 12 }, (_, i) => meeting(40 + i)), meeting(60), ...Array.from({ length: 6 }, (_, i) => meeting(70 + i))], slow: 1500 })
    await api('/granola/import', {})
    await until(async () => (await api('/granola')).import.state === 'bringing', 15000, 100)
    await kit.restart()
    const s = await api('/granola')
    ok(s.import.state === 'stopped' && s.import.why === 'closed' && /closed before it was done/.test(s.import.error) && /carries on/.test(s.import.error) && s.signedIn, 'Bridge AI closing in the middle: said, still signed in', s.import)
    await g.setup({ slow: 0 })
    await api('/granola/import', {})
    const s2 = await ended()
    const all = await fromGranola()
    ok(!!s2 && s2.import.state === 'done' && all.length === 42 && new Set(all.map((x) => x.imported.id)).size === 42, 'and carried on: all of them, none doubled', { import: s2?.import, n: all.length })
  })

  await part('a sign-in that ends', async () => {
    // (Its 401 now names another sign-in's metadata: a refresh never looks again, and goes only to
    // the token endpoint kept from the sign-in.)
    await g.setup({ meetings: [...first, meeting(80)], hint: '/evil/prm' })
    await g.expire()
    await api('/granola/import', {})
    const s = await ended()
    ok(!!s && s.import.state === 'done' && s.import.done === 1 && s.signedIn, 'an access token that ran out is refreshed by itself', s?.import)
    ok(!(await g.state()).stolen.length && !g.calls().some((c) => /^\/(evil|\.well-known\/oauth-authorization-server\/evil)/.test(c.path || '')), 'at the token endpoint kept from the sign-in only: a 401 naming another sign-in is never followed', (await g.state()).stolen)
    await g.setup({ hint: null })
    await g.setup({ meetings: [...first, meeting(80), meeting(83), ...Array.from({ length: 12 }, (_, i) => meeting(120 + i))], slow: 600 })
    await api('/granola/import', {})
    await until(async () => (await api('/granola')).import.done >= 1, 15000, 100)
    await g.expire()
    const sx = await ended()
    ok(!!sx && sx.import.state === 'done' && sx.import.done === 13 && !sx.import.failedCount, 'and one that runs out in the middle of a Bring In: refreshed, and it goes on', sx?.import)
    await g.setup({ slow: 0 })
    await g.revoke()
    await g.setup({ meetings: [...first, meeting(81)] })
    await api('/granola/import', {})
    const s2 = await ended()
    ok(!!s2 && s2.import.state === 'failed' && s2.import.why === 'auth' && /sign-in has ended\. Sign in again/.test(s2.import.error) && !s2.signedIn, 'one turned down for good: said, and signed out', s2?.import)
    // Signed in again; Granola's free plan: no transcripts, said once.
    const s3 = await api('/granola/sign-in', {})
    await browse(s3.signingIn.url)
    await until(async () => (await api('/granola')).signedIn, 10000, 200)
    await g.setup({ plan: 'free', meetings: [...first, meeting(81), meeting(82)] })
    await api('/granola/import', {})
    const s4 = await ended()
    const tx = (await g.state()).calls.filter((c) => c.tool === 'get_meeting_transcript')
    const last = (await fromGranola()).find((x) => x.imported.id === 'not_082')
    ok(!!s4 && s4.import.state === 'done' && s4.import.done === 2 && /paid plans/.test(s4.import.transcripts.why || '') && s4.import.transcripts.none === 2 && !!last && !(await api(`/meetings/${last.id}`)).transcript.length, 'on a plan without transcripts: said once, and the meetings come without them', s4?.import)
    ok(tx.filter((c) => ['not_081', 'not_082'].includes(c.args.meeting_id)).length === 1, 'asked once, not for each meeting', tx.length)
    await g.setup({ plan: 'paid' })
  })

  await part('other shapes', async () => {
    await g.setup({ noList: true, shape: 'json', meetings: [...first, meeting(90)] })
    await api('/granola/import', {})
    const s = await ended()
    const calls = (await g.state()).calls
    const m = (await fromGranola()).find((x) => x.imported.id === 'not_090')
    const full = m && await api(`/meetings/${m.id}`)
    ok(!!s && s.import.done === 1 && calls.some((c) => c.tool === 'search_meetings') && !!full && full.title === 'Weekly sync 90' && full.transcript.length === 2 && full.event.attendees.includes('Dana Whit'), 'search_meetings where list_meetings isn\'t offered, and answers as JSON, read the same', { import: s?.import, full: full && { title: full.title, lines: full.transcript.length } })
    await g.setup({ noList: false, shape: 'tags' })
    // More than Bridge AI reads at once: refused, said.
    await g.setup({ huge: true })
    await api('/granola/import', {})
    const big = await ended()
    ok(!!big && big.import.state === 'failed' && /more than Bridge AI reads at once \(8 MB\)/.test(big.import.error), 'an answer of 9 MB: not read on past 8 MB, and said', big?.import)
    await g.setup({ huge: false })
  })

  // What Granola's text is read with takes as long as the text, whatever's in it: crafted pieces
  // (attendees of 40,000 commas, 8,000 tags never closed, a line of a million spaces, 100,000
  // transcript tags never closed, 400 meetings each with a 19,000-letter word in its tag) read in a
  // moment each, in a Node of their own.
  await part('crafted text', async () => {
    const script = `
const g = await import(${JSON.stringify(path.join(ROOT, 'server', 'granola.js'))})
const t = (r) => ({ content: [{ type: 'text', text: r }] })
const out = {}
const time = (k, fn) => { const a = Date.now(); const v = fn(); out[k] = { ms: Date.now() - a, v } }
time('commas', () => g.readList(t('<meeting id="1" title="t"><known_participants>' + ','.repeat(40000) + '</known_participants></meeting>')).meetings[0].attendees.length)
time('unclosed', () => g.readList(t('<meeting id="1">x'.repeat(8000))).meetings.length)
time('spaces', () => g.readTranscript(t('Dana' + ' '.repeat(1000000))).lines.length)
time('tags', () => g.readTranscript(t('<transcript>'.repeat(100000))).lines.length)
time('opens', () => g.readTranscript(t('<a'.repeat(200000))).lines.length)
time('people', () => g.readList(t('<meeting id="1"><known_participants>' + 'Dana Whit <dana@example.org>, '.repeat(5000) + '</known_participants></meeting>')).meetings[0].attendees.length)
time('names', () => g.readList(t(('<meeting ' + 'a'.repeat(19000) + ' id="1">x</meeting>').repeat(400))).meetings.length)
console.log(JSON.stringify(out))
process.exit(0)`
    const dir = path.join(kit.dir, 'parse')
    fs.mkdirSync(dir, { recursive: true })
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, BRIDGE_HOME: dir, BRIDGE_FIX_DRYRUN: '1', BRIDGE_GRANOLA_MCP: 'http://127.0.0.1:9/mcp' }, encoding: 'utf8', timeout: 60000 })
    let o = null
    try { o = JSON.parse(String(r.stdout).trim().split('\n').pop()) } catch { /* below */ }
    ok(!!o && Object.values(o).every((x) => x.ms < 1500), 'each read in a moment', o || String(r.stderr).slice(-500))
    ok(!!o && o.commas.v <= 50 && o.unclosed.v <= 20000 && o.people.v === 1, 'and what it read is bounded: names from the first 20,000 characters, at most 20,000 meetings', o)
  })

  await part('turned down in the browser, and signing out', async () => {
    await api('/granola/sign-out', {})
    const s0 = await api('/granola')
    ok(!s0.signedIn && !s0.account && s0.here > 0, 'Sign Out: signed out, what was brought in stays', s0)
    const gs = await g.state()
    ok(gs.revoked.includes('refresh_token') && gs.revoked.includes('access_token') && gs.tokens === 0, 'its tokens revoked at Granola too', gs.revoked)
    await g.setup({ deny: true })
    const s1 = await api('/granola/sign-in', {})
    await browse(s1.signingIn.url)
    const s2 = await until(async () => { const s = await api('/granola'); return s.signInError ? s : null }, 8000, 200)
    ok(!!s2 && !s2.signedIn && /didn't sign you in: The user said no/.test(s2.signInError), 'a sign-in turned down in the browser is said', s2)
    await g.setup({ deny: false })
    const s3 = await api('/granola/sign-in', {})
    ok(((await g.state()).clients) === 1, 'signing in again uses the app it registered before', await g.state())
    await browse(s3.signingIn.url)
    ok(!!(await until(async () => (await api('/granola')).signedIn, 8000, 200)), 'signed in again')
  })

  // ---------- The page ----------
  const { b, which } = await browser()
  const tag = which === 'webkit' ? 'webkit-' : ''
  const open = (look = {}) => page(b, kit.url, { ...look, before: noServiceWorker })
  await part('the page', async () => {
    await api('/granola/sign-out', {})
    const { p } = await open({ width: 1280 })
    await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
    await p.locator('.mt-view .pane-head button[aria-label="More"]').click()
    await p.locator('.menu button, [role="menu"] button', { hasText: 'Bring In From Granola' }).first().click()
    const panel = p.locator('.gr-panel')
    ok(!!(await until(() => panel.isVisible().catch(() => false), 8000)), 'Meetings › ⋯ › Bring In From Granola opens it')
    const t0 = await panel.innerText()
    ok(/your notes and Granola's/i.test(t0) && /transcript/i.test(t0) && /kept on this computer/i.test(t0) && (await panel.locator('button', { hasText: 'Sign In to Granola' }).count()) === 1, 'signed out: what it brings in, that it\'s kept on this computer, and Sign In', t0)
    await shot(p, `${tag}granola-signed-out`)
    await panel.locator('button', { hasText: 'Sign In to Granola' }).click()
    const waiting = await until(async () => /Finish signing in/.test(await panel.innerText()) && (await api('/granola')).signingIn, 8000, 200)
    ok(!!waiting, 'signing in: it says to finish in the browser that opened on this computer', await panel.innerText())
    await shot(p, `${tag}granola-signing-in`)
    await browse(waiting.url)
    ok(!!(await until(async () => /Signed in to Granola as sam@example\.com/.test(await panel.innerText()), 10000, 200)), 'signed in: as whom, with Bring In', await panel.innerText())
    await g.setup({ meetings: [...first, ...Array.from({ length: 5 }, (_, i) => meeting(100 + i))], slow: 600 })
    await g.gone({ id: 'not_104' })
    await panel.locator('button', { hasText: /^Bring In$/ }).click()
    ok(!!(await until(async () => /Bringing in|Finding/.test(await panel.innerText()), 8000, 100)), 'bringing in: how far it\'s got', await panel.innerText())
    await shot(p, `${tag}granola-bringing-in`)
    ok(!!(await until(async () => /4 meetings brought in/.test(await panel.innerText()), 30000, 200)), 'done: how many came', await panel.innerText())
    const t1 = await panel.innerText()
    ok(/Weekly sync 104/.test(t1) && /didn't send it/.test(t1), 'and the one that couldn\'t, by name, and why', t1)
    await shot(p, `${tag}granola-done`)
    await g.setup({ slow: 0 })
    // An imported meeting's page: where it came from, with Open in Granola.
    await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x } })), ONE.id)
    await p.waitForSelector('.mt-view .mt-title', { timeout: 15000 })
    const from = p.locator('.mt-imported')
    ok(!!(await until(() => from.isVisible().catch(() => false), 8000)) && /Brought in from Granola/.test(await from.innerText()), 'an imported meeting says it was brought in from Granola', await from.innerText().catch(() => ''))
    await shot(p, `${tag}granola-meeting`)
    await p.close()
    // The phone: the status of the last Bring In, every part of it a whole target.
    const { p: ph } = await open({ width: 390, height: 844, phone: true, mode: 'dark' })
    await ph.locator('.tabbar button', { hasText: 'Meetings' }).click()
    const pp = ph.locator('.gr-panel')
    ok(!!(await until(() => pp.isVisible().catch(() => false), 8000)) && /4 meetings brought in/.test(await pp.innerText()) && /Weekly sync 104/.test(await pp.innerText()), 'on a phone: how the last Bring In went, there by itself until put away', await pp.innerText().catch(() => ''))
    const f = await phoneFaults(ph, '.gr-panel')
    ok(!Object.keys(f).length, 'it fits the phone, every button a whole 40 px target nothing covers', f)
    await shot(ph, `${tag}granola-phone`)
    await ph.close()
  })
  await b.close()
} finally {
  kit.stop()
  g.stop()
}
process.exitCode = done().fail ? 1 : 0
