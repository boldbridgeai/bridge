// What Insights tells you in the demo (server/findings.js), in the same shapes: a month of the Studio Mac's
// made-up projects and meetings, the days counted from today. A new install has nothing to tell yet.
const DAY = 864e5
const H = 3600000
const iso = (t) => new Date(t).toISOString()
const on = (ago, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() - ago); d.setHours(h, m, 0, 0); return +d }
const fail = (msg, status = 400) => { throw Object.assign(new Error(msg), { status }) }

const SHOP = ['Fix the cart total', 'Add Apple Pay to the checkout', 'Speed up the product page', 'Write tests for refunds', 'Show the delivery date earlier', 'Tidy the checkout form', 'Add gift cards', 'Fix the mobile menu', 'Retry failed payments', 'Move prices to the new table', 'Sort the reviews by date']

// code(name): a project's folder; meetings: [{ id, title, startedAt }], the newest first.
export function createFindings({ all, code, meetings }) {
  const away = new Set()
  const shop = { dir: code('acme-shop'), name: 'acme-shop' }
  const row = (t, i, place = shop) => ({ sid: `demo-was-${i}`, kind: i % 3 ? 'claude' : 'codex', label: i % 3 ? 'Claude Code' : 'Codex', cwd: place.dir, name: SHOP[i % SHOP.length], place: place.name, at: iso(t) })
  const rows = (marks) => marks.map((t, i) => row(t, i)).reverse()
  const told = [27, 25, 22, 20, 17, 15, 12, 9, 6, 3, 1].map((d, i) => on(d, 10 + (i % 7), 20))
  const clash = [28, 26, 24, 21, 19, 16, 13, 11, 8, 5, 2].map((d, i) => on(d, 11 + (i % 6), 40))
  // (Evenings: when you last wrote, when the last agent stopped; two nights with one at work till morning.)
  const nights = Array.from({ length: 21 }, (_, i) => 28 - i).filter((d) => ![0, 6].includes(new Date(on(d, 12)).getDay())).map((d, i) => {
    const last = on(d, 18, (i * 17) % 50), over = d === 20 || d === 13 || i === 4
    return { day: new Date(last).toLocaleDateString('en-CA'), last, end: last + (over ? 6.5 * H + i * 6e5 : (6 + ((i * 7) % 20)) * 6e4), ms: over ? 6 * H : 6e5, pr: over, over }
  })
  const late = nights.filter((x) => x.over)
  const billing = { dir: code('billing-api'), name: 'billing-api' }
  const starts = [['billing-api', 58000, 84000, 16], ['acme-shop', 21000, 47000, 38], ['docs-site', 17000, 33000, 11]]
  // One item, in the last four of a series.
  const run = meetings.filter((m) => m.title === 'Checkout launch sync').slice(0, 4).reverse()
  const said = ['Get the refund copy signed off', 'Get the refund copy signed off by legal', 'Get the refund copy signed off', 'Get the refund copy signed off before launch'].slice(-run.length)
  const every = () => [
    { id: 'clash', key: 'demo-clash', tab: 'work', weight: 80, file: 'src/checkout/cart.js', how: 'code', n: clash.length, rest: 5, agents: 9, ms: 2.4 * H, where: shop, files: [{ file: 'src/checkout/cart.js', n: clash.length, marks: clash }, { file: 'package.json', n: 3, marks: [on(23, 12), on(14, 15), on(4, 10)] }, { file: 'src/App.jsx', n: 2, marks: [on(18, 16), on(7, 11)] }], from: rows(clash).slice(0, 9) },
    { id: 'told', key: 'demo-told', tab: 'work', weight: 70, text: 'Run the tests before you open a pull request', n: told.length, where: { ...shop, known: true }, marks: told, from: rows(told) },
    { id: 'overnight', key: 'demo-overnight', tab: 'work', weight: 64, n: late.length, good: late.length, rest: nights.length - late.length, usual: 9e5, where: billing, begun: 18 * 60 + 30, like: ['Move the old invoices to the new schema', 'Backfill October and check the totals'], nights, from: late.map((x, i) => ({ ...row(x.end, i + 1, billing), name: ['Move the old invoices to the new schema', 'Backfill October and check the totals', 'Write the missing API tests'][i % 3] })) },
    { id: 'start', key: 'demo-start', tab: 'work', weight: 72, where: billing, which: null, n: 16, at: 58000, other: 20000, share: 0.69, projects: starts.map(([name, start, each, n]) => ({ name, start, each, n })), from: Array.from({ length: 16 }, (_, i) => row(on(1 + i, 10 + (i % 7)), i, billing)) },
    ...(run.length >= 3 ? [{ id: 'again', key: 'demo-again', tab: 'meetings', weight: 82, text: said.at(-1), who: 'Marco', to: null, yours: false, series: 'Checkout launch sync', n: run.length, run: run.map((m, i) => ({ id: m.id, title: m.title, at: m.startedAt, text: said[i], key: `demo${i}` })), item: { id: run.at(-1).id, key: `demo${run.length - 1}` }, days: Math.round((Date.now() - Date.parse(run[0].startedAt)) / DAY) }] : []),
  ].filter((f) => !away.has(f.id)).sort((a, b) => b.weight - a.weight)
  const view = () => ({
    list: all ? every() : [], updating: false, away: [...away].map((id) => `${id}:demo-${id}`),
    basis: { sessions: all ? 102 : 0, days: all ? 26 : 0, hours: all ? 73 : 0, meetings: all ? 34 : 0, met: all ? 17 : 0, words: true, earlier: false, since: all ? 29 : 0, from: new Date(Date.now() - 30 * DAY).toLocaleDateString('en-CA'), to: new Date().toLocaleDateString('en-CA'), opens: 'overview' },
  })
  // The report, written two days ago (server/report.js's shape), on what's above and what was said in a few
  // conversations of their own.
  const talk = (id, ago, h, name, kind = 'claude') => [id, { sid: `demo-said-${id}`, kind, label: kind === 'codex' ? 'Codex' : 'Claude Code', name, place: 'acme-shop', cwd: shop.dir, at: iso(on(ago, h, 30)) }]
  const cites = Object.fromEntries([
    talk('c1', 24, 15, 'Add Apple Pay to the checkout'), talk('c2', 16, 11, 'Tidy the checkout form'), talk('c3', 9, 14, 'Fix the mobile menu', 'codex'),
    talk('c4', 19, 10, 'Fix the cart total'), talk('c5', 7, 16, 'Retry failed payments'), talk('c6', 12, 13, 'Speed up the product page', 'codex'), talk('c7', 5, 10, 'Write tests for refunds'),
    ['m1', { meeting: run.at(-1)?.id, title: 'Checkout launch sync', at: run.at(-1)?.startedAt }],
  ].filter(([, x]) => x.sid || x.meeting))
  const has = (...ids) => ids.filter((id) => cites[id])
  const rules = [
    { text: 'Change only what was asked for. If something else should change too, say so and leave it.', why: null, where: { ...shop, known: true }, examples: [{ cite: 'c2', quote: 'I only asked for the spacing. Put the field order back.' }] },
    { finding: 'told:demo-told' },
  ]
  const wrote = iso(on(2, 9, 12))
  const story = () => {
    const found = every().filter((f) => f.tab !== 'meetings')
    return {
      report: all ? {
        v: 2, at: wrote, by: 'Opus 5.5', reader: 'Haiku 5.5', who: 'cli:claude', from: new Date(on(31, 12)).toLocaleDateString('en-CA'), to: new Date(on(2, 12)).toLocaleDateString('en-CA'), n: { sessions: 98, meetings: 33, read: 91, of: 91 },
        findings: Object.fromEntries(found.map((f) => [`${f.id}:${f.key}`, f])),
        glance: {
          working: [{ text: 'Apple Pay is in the checkout, failed payments are tried again, and refunds have tests.' }],
          hindering: [{ text: 'Agents change more than you ask for, most often in the checkout.' }],
          quick: [{ text: 'One rule covers it: change only what was asked. It\'s below, ready to add.' }],
          bigger: [{ finding: 'clash:demo-clash' }],
        },
        areas: [
          { name: 'The checkout', text: 'It takes Apple Pay, its form was tidied, and a payment that fails is tried again. You went through what\'s left before launch with Marco and the others.', n: 27, merged: 11, commits: 40, meetings: 4, cites: has('c1', 'c2', 'c5', 'm1') },
          { name: 'Product pages', text: 'They load faster, reviews sort by date, and the mobile menu closes when it should.', n: 16, merged: 7, commits: 22, meetings: 0, cites: has('c6', 'c3') },
          { name: 'Refunds and invoices', text: 'Refunds have tests now, and the old invoices moved to the new schema overnight.', n: 14, merged: 5, commits: 19, meetings: 0, cites: has('c7') },
        ],
        well: [{ title: 'You ask for the smallest version first', text: 'Apple Pay began as one button on a test page, and went into the checkout once you had seen it work.', cites: has('c1') }, { finding: 'overnight:demo-overnight', cites: [] }],
        wrong: [
          { title: 'Agents change more than you asked for', text: 'A small request comes back with extras: fields in another order, a menu with new icons, a rounding rule moved to another file. You had each one put back.', examples: [{ cite: 'c2', quote: 'I only asked for the spacing. Put the field order back.' }, { cite: 'c3', quote: 'Why are there new icons? Just make it close.' }, { cite: 'c4', quote: 'Leave the rounding where it was, only fix the total.' }] },
          { finding: 'clash:demo-clash', text: 'The payment, form and gift card work all goes through it.', examples: [] },
          { finding: 'told:demo-told', text: null, examples: [] },
          { finding: 'start:demo-start', text: null, examples: [] },
        ],
        rules, tries: [{ finding: 'overnight:demo-overnight' }],
        prompts: [{ finding: 'clash:demo-clash' }, { title: 'Find what else is slow', text: 'The product page is faster now. Measure the five other pages people open most, with nothing cached, and list them slowest first with what takes the time on each. Don\'t change anything yet.', project: 'acme-shop', dir: shop.dir, cites: has('c6') }, { finding: 'start:demo-start' }],
        cites, used: { reader: { in: 0, out: 0, n: 0 }, writer: { in: 0, out: 0, n: 0 } }, dropped: {},
      } : null,
      job: null, error: null, weekly: false, asked: true, who: null, words: true, reads: all ? 95 : 0, new: all ? 4 : null, old: null, with: { who: 'Claude Code', takes: 'Haiku 5.5' },
      side: 'main', sides: [], may: { change: true, off: true, keepFirst: false, app: true, computer: 'this computer' },
    }
  }
  const is = (b) => view().list.find((f) => f.id === b?.id && f.key === b?.key) || fail('That isn\'t here any more', 404)
  return {
    view, story,
    plan: () => ({ ok: true, who: 'cli:claude', by: 'Opus 5.5', local: false, takes: 'cli:claude', reader: 'Haiku 5.5', can: null, not: [], meetings: true, tokens: 11000, new: 4, reads: 95, of: 95 }),
    storyRule: (b) => { const x = rules[Number(b?.i)]; if (!x || x.finding) fail('That isn\'t in the report any more', 404); const text = String(b?.text || '').trim() || fail('Say what the rule is'); x.saved = { projects: [x.where.name], text, at: iso(Date.now()) }; return { ...story(), saved: x.saved } },
    notNow: (b) => { away.add(is(b).id); return view() },
    rule: (b) => { const f = is(b); const text = String(b?.text || '').trim() || fail('Say what the rule is'); const own = rules.find((x) => x.finding === `${f.id}:${f.key}`); if (own) own.saved = { projects: [f.where.name], text, at: iso(Date.now()) }; else away.add(f.id); return { ...view(), saved: { projects: [f.where.name], text } } },
  }
}
