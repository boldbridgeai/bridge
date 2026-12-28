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
    { id: 'start', key: 'demo-start', tab: 'usage', weight: 72, where: billing, which: null, n: 16, at: 58000, other: 20000, share: 0.69, projects: starts.map(([name, start, each, n]) => ({ name, start, each, n })), from: Array.from({ length: 16 }, (_, i) => row(on(1 + i, 10 + (i % 7)), i, billing)) },
    ...(run.length >= 3 ? [{ id: 'again', key: 'demo-again', tab: 'meetings', weight: 82, text: said.at(-1), who: 'Marco', to: null, yours: false, series: 'Checkout launch sync', n: run.length, run: run.map((m, i) => ({ id: m.id, title: m.title, at: m.startedAt, text: said[i], key: `demo${i}` })), item: { id: run.at(-1).id, key: `demo${run.length - 1}` }, days: Math.round((Date.now() - Date.parse(run[0].startedAt)) / DAY) }] : []),
  ].filter((f) => !away.has(f.id)).sort((a, b) => b.weight - a.weight)
  const view = () => ({
    list: all ? every() : [], updating: false,
    basis: { sessions: all ? 102 : 0, days: all ? 26 : 0, hours: all ? 73 : 0, meetings: all ? 34 : 0, met: all ? 17 : 0, words: true, earlier: false, since: all ? 29 : 0, from: new Date(Date.now() - 30 * DAY).toLocaleDateString('en-CA'), to: new Date().toLocaleDateString('en-CA'), opens: 'overview' },
  })
  const is = (b) => view().list.find((f) => f.id === b?.id && f.key === b?.key) || fail('That isn\'t here any more', 404)
  return {
    view,
    notNow: (b) => { away.add(is(b).id); return view() },
    rule: (b) => { const f = is(b); const text = String(b?.text || '').trim() || fail('Say what the rule is'); away.add(f.id); return { ...view(), saved: { projects: [f.where.name], text } } },
  }
}
