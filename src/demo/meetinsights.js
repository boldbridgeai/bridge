// Meeting Insights and People on the Studio Mac: eleven weeks of made-up meetings before the two
// the demo opens with (feeds.js makeMeetings), and all of them added up the way the server does
// (server/meetinsights.js insights, list and person), in the same shapes, so Insights and People show
// what they show for someone who records their meetings. Each meeting's digest (who talked how long,
// words, questions, its people, the words its summary uses, its action items) is made up with it, as
// the server reads one from a transcript, and the people are put together from the ways their names
// are written, as there. The calendar's next meeting with someone is the demo's calendar (feeds.js).
import { calendarRange } from './feeds.js'

const DAY = 864e5
const iso = (ms) => new Date(ms).toISOString()
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
// The same made-up numbers on every visit.
const rand = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

// ---------- The people ----------
// Acme's people as the calendar writes them, a name and an address; Juniper Goods (example.org) is
// a customer.
const P = {
  priya: 'Priya Shah <priya@example.com>', marco: 'Marco Rossi <marco@example.com>', dana: 'Dana Kim <dana@example.com>',
  sam: 'Sam Okafor <sam@example.com>', ana: 'Ana Lima <ana@example.com>', leo: 'Leo Martin <leo@example.com>',
  wei: 'Wei Chen <wei@example.com>', grace: 'Grace Park <grace@example.com>', omar: 'Omar Haddad <omar@example.com>',
  lucia: 'Lucia Romero <lucia@example.com>', ben: 'Ben Carter <ben@example.com>',
  hannah: 'Hannah Weber <hannah@example.org>', tom: 'Tom Becker <tom@example.org>',
  kofi: 'Kofi Mensah <kofi@example.com>',
  rahul: 'Rahul Mehta', chloe: 'Chloe Dubois',
}
const nameOf = (k) => P[k].replace(/\s*<.*$/, '')
const TEAM = ['priya', 'marco', 'dana', 'sam', 'wei', 'grace']

// ---------- What each kind of meeting is about ----------
// A few of each, taken in turn: what was said (a few lines), the summary, and the words it uses
// (none for a standup's round of updates, so what you talk about with someone is what you meet on).
const line = (t0, who, text) => ({ t0, t1: t0 + Math.max(4, Math.round(text.length / 14)), src: who ? 'them' : 'you', text, ...(who ? { name: nameOf(who) } : {}) })
const ABOUT = {
  standup: [
    { lines: [[null, 'Morning. Quick round: what shipped, what\'s blocked?'], ['marco', 'Billing tests are green again. The webhook retries go out today.'], ['priya', 'The address form on checkout is done; the payment step is next.'], ['sam', 'Orders page mockups are ready for Thursday\'s review.']],
      summary: '## Summary\n- Billing tests are green; **webhook retries** ship today.\n- Checkout\'s address form is done; the **payment step** is next.\n\n## Action items\n- [x] Marco: ship the webhook retries\n- [x] Sam: share the orders page mockups', topics: [] },
    { lines: [[null, 'Morning, everyone. Anything blocked?'], ['wei', 'Docs search is slow on the big pages. I\'m looking at the index.'], ['grace', 'The CSV export passes on desktop; mobile still cuts off the last column.'], ['priya', 'Load test for checkout is booked for Wednesday night.']],
      summary: '## Summary\n- **Docs search** is slow on long pages; Wei is on the index.\n- **CSV export** cuts off a column on mobile.\n- The checkout **load test** runs Wednesday night.\n\n## Action items\n- [x] Grace: file the mobile CSV export bug\n- [x] Wei: profile the docs search index', topics: [] },
    { lines: [[null, 'Let\'s keep it short today.'], ['dana', 'Release notes for 1.8 need a draft by Friday.'], ['marco', 'The tax rounding fix is in review.'], ['sam', 'Empty states for orders are done.']],
      summary: '## Summary\n- **Release notes** for 1.8 are due Friday.\n- The **tax rounding** fix is in review.\n- **Empty states** for the orders page are done.\n\n## Action items\n- [x] You: draft the 1.8 release notes\n- [x] Marco: merge the tax rounding fix', topics: [] },
  ],
  launch: [
    { lines: [[null, 'Where are we with the new checkout?'], ['priya', 'The payment step works end to end on staging.'], ['marco', 'billing-api takes the new order shape; I\'d like a load test before launch.'], [null, 'Agreed. Let\'s plan the rollout behind a flag.']],
      summary: '## Summary\n- The new **payment step** works end to end on staging.\n- A **load test** comes before launch.\n\n## Decisions\n- Roll out behind a **feature flag**, 10% first.\n\n## Action items\n- [x] You: write the rollout plan\n- [x] Marco: set up the load test', topics: ['Payment step', 'Load test', 'Feature flag'] },
    { lines: [[null, 'How did the flag rollout go?'], ['priya', 'Ten percent for two days, no errors. Conversion is up a little.'], ['marco', 'p95 is fine; the order totals match billing.'], [null, 'Then fifty percent on Monday.']],
      summary: '## Summary\n- The **feature flag** at 10%: no errors, conversion slightly up.\n- Order totals match **billing-api**.\n\n## Decisions\n- 50% on Monday.\n\n## Action items\n- [x] Priya: raise the flag to 50%\n- [x] You: tell support about the new checkout', topics: ['Feature flag', 'Conversion', 'Order totals'] },
  ],
  oneOnOne: [
    { lines: [[null, 'How was your week?'], ['dana', 'Busy, but good. I wanted to talk about the hiring plan.'], [null, 'We need a frontend engineer for the orders page.'], ['dana', 'Then let\'s open the role this week.']],
      summary: '## Summary\n- We need a frontend engineer for the orders page.\n\n## Action items\n- [x] Dana: open the **frontend role**\n- [x] You: write the role description', topics: ['Hiring plan', 'Frontend role'] },
    { lines: [[null, 'Can we look at the roadmap for next quarter?'], ['dana', 'Saved carts are the top ask from customers.'], [null, 'Then saved carts first, and docs search after.']],
      summary: '## Summary\n- **Saved carts** are the top ask; then **docs search**.\n\n## Action items\n- [x] You: draft the saved carts brief', topics: ['Roadmap', 'Saved carts', 'Docs search'] },
    { lines: [[null, 'I\'d like more time for deep work.'], ['dana', 'Let\'s move the design review to Thursdays only.'], [null, 'That frees Tuesday afternoons. Thanks.']],
      summary: '## Summary\n- Fewer meetings: the **design review** moves to Thursdays.\n\n## Action items\n- [x] Dana: move the design review', topics: ['Deep work', 'Design review'] },
  ],
  design: [
    { lines: [['sam', 'Two options for the filters on mobile: a sheet, or chips above the list.'], ['priya', 'Chips. A sheet hides how many orders match.'], [null, 'Chips, then. And the CSV export button?'], ['ana', 'Support wants it where people look first: the header.']],
      summary: '## Summary\n- **Filters on mobile** become chips above the list.\n- The **CSV export** button goes in the header.\n\n## Action items\n- [x] Sam: update the mockups with chips\n- [x] You: check the export with Ana\'s team', topics: ['Filters on mobile', 'CSV export', 'Orders page'] },
    { lines: [['sam', 'Here are the empty states: no orders yet, and nothing matches.'], ['ana', 'Can the empty one link to the import guide?'], [null, 'Yes. Let\'s keep the copy short.']],
      summary: '## Summary\n- **Empty states** for the orders page, with a link to the import guide.\n\n## Action items\n- [x] Sam: add the import guide link\n- [x] Priya: build the empty states', topics: ['Empty states', 'Orders page', 'Import guide'] },
  ],
  billing: [
    { lines: [['marco', 'Invoice PDFs are next. The old template breaks on long addresses.'], ['leo', 'Finance needs the tax line on every invoice too.'], [null, 'Then both in one change.']],
      summary: '## Summary\n- **Invoice PDFs**: a new template, with the **tax line** on every invoice.\n\n## Action items\n- [x] Marco: build the new invoice template\n- [x] Leo: send the tax line wording', topics: ['Invoice PDFs', 'Tax line', 'billing-api'] },
    { lines: [['leo', 'Refunds take three days to show in the ledger.'], ['marco', 'The refund flow writes once a night. I can make it write as it happens.'], [null, 'Let\'s do that next.']],
      summary: '## Summary\n- The **refund flow** writes to the ledger nightly; it should write right away.\n\n## Action items\n- [x] Marco: write refunds to the ledger as they happen', topics: ['Refund flow', 'Ledger', 'billing-api'] },
  ],
  demo: [
    { lines: [['priya', 'Checkout first: here\'s the new payment step.'], ['wei', 'Docs search, now under a second on every page.'], ['omar', 'The warehouse team has live stock counts.'], [null, 'Great work, everyone.']],
      summary: '## Summary\n- The new **payment step**, **docs search** under a second, and live **stock counts**.', topics: ['Stock counts'] },
    { lines: [['sam', 'The orders page, with filters as chips.'], ['lucia', 'Marketing\'s new landing pages are live.'], ['ben', 'Mobile app beta goes out next week.'], [null, 'Thanks, all.']],
      summary: '## Summary\n- The **orders page** with chips, new **landing pages**, and the **mobile beta** next week.', topics: ['Landing pages', 'Mobile beta'] },
  ],
  customer: [
    { lines: [['hannah', 'Our team orders in bulk, and checkout makes them add items one by one.'], [null, 'A bulk order form is on our list. What would it need?'], ['tom', 'Paste a list of SKUs and quantities, that\'s all.']],
      summary: '## Summary\n- Juniper Goods orders in bulk; they want a **bulk order** form.\n\n## Action items\n- [x] You: send Juniper Goods the bulk order mockup\n- [x] Priya: scope a bulk order form', topics: ['Bulk orders', 'Juniper Goods', 'Checkout'] },
    { lines: [['hannah', 'The new checkout is much faster for us.'], ['tom', 'Invoices still come as one PDF a month. Could they be per order?'], [null, 'Per-order invoices are coming with the new template.']],
      summary: '## Summary\n- Juniper Goods likes the new **checkout**.\n- They want **invoices** per order.\n\n## Action items\n- [ ] You: tell Juniper Goods when per-order invoices ship', topics: ['Checkout', 'Invoices', 'Juniper Goods'] },
  ],
  interview: [
    { lines: [[null, 'Tell us about a page you built that you\'re proud of.'], ['sam', 'And how you checked it worked for keyboard users?']],
      summary: '## Summary\n- Frontend interview: a strong **portfolio**, good on **accessibility**.\n\n## Action items\n- [x] You: send feedback to the recruiter', topics: ['Portfolio', 'Accessibility'] },
  ],
  brainstorm: [
    { lines: [[null, 'Saved carts: what should they do?'], ['priya', 'Follow you between devices once you sign in.'], ['sam', 'And a small badge so you know something\'s waiting.'], ['marco', 'Keep them for thirty days; billing doesn\'t need to know.']],
      summary: '## Summary\n- **Saved carts** follow you between devices, with a badge, kept 30 days.\n\n## Action items\n- [x] Sam: sketch the cart badge\n- [x] You: write up the saved carts brief', topics: ['Saved carts', 'Cart badge'] },
  ],
  tax: [
    { lines: [['leo', 'Some Texas receipts are a cent off the ledger.'], ['marco', 'tax() rounds half to even; the ledger rounds half up.'], [null, 'Then the fix is one line, and a test.']],
      summary: '## Summary\n- Texas receipts a cent off: **tax rounding** half to even against the ledger\'s half up.\n\n## Action items\n- [x] Marco: round tax half up, with a test', topics: ['Tax rounding', 'Ledger'] },
  ],
  invoice: [
    { lines: [['sam', 'The new invoice template: the tax line under the subtotal, the address on two lines.'], ['leo', 'Finance is happy with that.'], ['marco', 'Then per-order invoices can use it too.']],
      summary: '## Summary\n- The new **invoice template** is agreed: tax line under the subtotal.\n- **Per-order invoices** will use it.\n\n## Action items\n- [x] Marco: ship the new invoice template', topics: ['Invoice template', 'Tax line', 'Per-order invoices'] },
  ],
  migration: [
    { lines: [['kofi', 'Half the docs pages are on the new site now.'], ['wei', 'The old URLs all lead to the new pages.'], [null, 'Good. What\'s left after the guides?']],
      summary: '## Summary\n- Half the pages are on the **new docs site**; the **old URLs** lead there.\n\n## Action items\n- [x] Kofi: move the guides\n- [x] Wei: check the old URLs', topics: ['Docs migration', 'Old URLs'] },
    { lines: [['kofi', 'The guides are over. The API reference is next.'], ['wei', 'It\'s generated, so it can move in one go.']],
      summary: '## Summary\n- The guides are on the new site; the **API reference** moves next, in one go.\n\n## Action items\n- [x] Kofi: move the API reference', topics: ['Docs migration', 'API reference'] },
  ],
  docs: [
    { lines: [['wei', 'Search is the last piece of the docs site move.'], ['dana', 'Can it wait a sprint?'], [null, 'It can, if the old search stays up meanwhile.']],
      summary: '## Summary\n- **Docs search** waits a sprint; the old one stays up.\n\n## Action items\n- [x] Wei: keep the old docs search running', topics: ['Docs search', 'Docs site'] },
  ],
  retro: [
    // In a room, the voices not told apart: every line is the room's mic.
    { lines: [[null, 'What went well with the checkout beta?'], [null, 'The flag let us roll back in a minute, and support had the answers ready.'], [null, 'And next time?'], [null, 'The load test, earlier. We ran it two days before launch.']],
      summary: '## Summary\n- The **checkout beta** went well: the flag made rolling back quick.\n- The **load test** should come earlier next time.\n\n## Action items\n- [x] You: add a load test to the launch checklist', topics: ['Checkout beta', 'Load test'] },
  ],
}

// ---------- The weeks before ----------
// Six months of meetings before the demo's two (launch: the Checkout launch sync, oneOnOne: the
// 1:1 with Dana; feeds.js meetingDays), at the times the demo's calendar has them, more of them
// these last two months as the checkout launch got going: the standup at 9:30 on some weekdays, the
// 1:1 weekly (but two weeks away), billing-api every other Tuesday and demo day every other Friday
// all along; the design review every other Thursday, then weekly; the launch sync weekly these two
// months; the docs site move in the summer; and customer calls, interviews, a brainstorm and a few one-off meetings, three of them back
// to back. Each with what its digest is made from (how). Only the ones before the launch sync, so
// the two stay the newest.
export function makeHistory({ launch, oneOnOne }) {
  const r = rand(29)
  const out = []
  const turn = {}
  const at = (d, h, m) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x }
  const weekday = (d) => d.getDay() >= 1 && d.getDay() <= 5
  // What the n-th meeting of a kind is about.
  const pick = (kind) => { const list = ABOUT[kind]; const n = turn[kind] = ((turn[kind] ?? -1) + 1); return list[n % list.length] }
  const add = (key, title, start, { mins, invite, kind = 'general', people, share, room = false, speakers = null, open = false }) => {
    if (start.getTime() >= launch.getTime()) return null
    const about = pick(key)
    const seconds = Math.round(mins * 60 * (0.9 + r() * 0.2))
    const end = start.getTime() + seconds * 1000
    // Your action items ticked, but in the newest few, where some are still open.
    const summary = open || start.getTime() < launch.getTime() - 9 * DAY ? about.summary : about.summary.replace(/- \[x\] (You:)/g, '- [ ] $1')
    const m = {
      id: `demo-${key}-${ymd(start)}`, title, startedAt: iso(start.getTime()), endedAt: iso(end), seconds, status: 'done', kind, call: room ? 'off' : 'on', language: 'en',
      event: { title, start: iso(start.getTime()), end: iso(start.getTime() + invite * 6e4), attendees: people.map((k) => P[k]) },
      levels: null, waiting: 0, pending: 0, saved: null, notes: '',
      transcript: about.lines.map(([who, text], i) => line(i * 11, who, text)), summary,
    }
    // (You spoke a little less before the checkout launch, when you led fewer of them.)
    out.push({ m, how: { share: start.getTime() < launch.getTime() - 88 * DAY ? share * 0.88 : share, room, speakers: speakers || people, topics: about.topics } })
    return m
  }
  for (let back = 1; back <= 182; back++) {
    const d = new Date(launch); d.setDate(d.getDate() - back)
    if (!weekday(d)) continue
    const wd = d.getDay()
    const week = Math.floor(back / 7)
    if (r() < 0.42) add('standup', 'Team standup', at(d, 9, 30), { mins: 15, invite: 15, kind: 'standup', people: TEAM, share: 0.16, speakers: ['marco', 'priya', 'sam', 'wei', 'grace', 'dana'] })
    if (wd === launch.getDay() && back % 7 === 0 && week <= 8) add('launch', 'Checkout launch sync', at(d, 10, 0), { mins: 29, invite: 30, people: week <= 3 ? ['priya', 'marco', 'ana'] : ['priya', 'marco'], share: 0.36 })
    if (wd === 4 && (week <= 9 || week % 2 === 0)) add('design', 'Design review: orders page', at(d, 14, 0), { mins: week % 3 === 1 ? 54 : 44, invite: 45, people: ['sam', 'priya', 'ana'], share: 0.24 })
    if (wd === 2 && week % 2 === 1) add('billing', 'billing-api planning', at(d, 11, 0), { mins: 40, invite: 45, people: ['marco', 'leo'], share: 0.33 })
    if (wd === 5 && week % 2 === 0) add('demo', 'Demo day', at(d, 16, 0), { mins: 58, invite: 60, people: [...TEAM, 'ana', 'leo', 'omar', 'lucia', 'ben'], share: 0.05, speakers: ['priya', 'wei', 'omar', 'sam', 'lucia', 'ben'] })
  }
  // The docs site move with Kofi, weekly in the summer, before he moved to another team.
  for (let w = 15; w <= 21; w++) { const d = new Date(launch); d.setDate(d.getDate() - 7 * w); d.setDate(d.getDate() + (2 - d.getDay())); add('migration', 'Docs site migration', at(d, 15, 0), { mins: 25, invite: 30, people: ['kofi', 'wei'], share: 0.3 }) }
  // The 1:1 with Dana, weekly before the demo's.
  for (let w = 1; w <= 25; w++) { if (w === 9 || w === 17) continue; const d = new Date(oneOnOne); d.setDate(d.getDate() - 7 * w); add('oneOnOne', '1:1 with Dana', at(d, 15, 30), { mins: w % 4 === 2 ? 36 : 27, invite: 30, kind: 'one_on_one', people: ['dana'], share: 0.47 }) }
  // The rest, a few weeks back each, on a weekday.
  const on = (weeksBack, wd) => { const d = new Date(launch); d.setDate(d.getDate() - 7 * weeksBack); d.setDate(d.getDate() + (wd - d.getDay())); if (d >= launch) d.setDate(d.getDate() - 7); return d }
  add('customer', 'Juniper Goods: checkout feedback', at(on(8, 3), 13, 0), { mins: 34, invite: 30, kind: 'customer', people: ['hannah', 'tom', 'priya'], share: 0.29 })
  add('customer', 'Juniper Goods: checkout feedback', at(on(4, 3), 13, 0), { mins: 31, invite: 30, kind: 'customer', people: ['hannah', 'tom', 'priya'], share: 0.27 })
  add('customer', 'Juniper Goods: checkout feedback', at(on(1, 3), 13, 0), { mins: 38, invite: 30, kind: 'customer', people: ['hannah', 'tom', 'priya'], share: 0.31, open: true })
  add('interview', 'Interview: frontend engineer', at(on(3, 2), 13, 30), { mins: 45, invite: 45, kind: 'interview', people: ['rahul', 'sam'], share: 0.22 })
  add('interview', 'Interview: frontend engineer', at(on(2, 1), 13, 30), { mins: 47, invite: 45, kind: 'interview', people: ['chloe', 'sam'], share: 0.2 })
  add('brainstorm', 'Brainstorm: saved carts', at(on(5, 1), 14, 0), { mins: 50, invite: 60, kind: 'brainstorm', people: ['priya', 'sam', 'marco'], share: 0.3 })
  add('docs', 'Docs site search', at(on(6, 3), 11, 0), { mins: 22, invite: 30, people: ['wei', 'dana'], share: 0.35 })
  add('retro', 'Checkout beta retro', at(on(7, 5), 11, 0), { mins: 41, invite: 45, people: ['priya', 'marco', 'sam', 'ana', 'grace'], share: 0, room: true })
  // A busy morning with finance: the last billing-api planning, with a meeting just before it and
  // one just after.
  const plan = out.filter((x) => x.m.title === 'billing-api planning').sort((a, b) => (a.m.startedAt < b.m.startedAt ? 1 : -1))[0]?.m
  if (plan) {
    const t0 = Date.parse(plan.startedAt)
    add('tax', 'Texas tax rounding', new Date(t0 - 20 * 6e4), { mins: 17, invite: 20, people: ['leo', 'marco'], share: 0.34 })
    add('invoice', 'Invoice template review', new Date(Date.parse(plan.endedAt) + 2 * 6e4), { mins: 25, invite: 30, people: ['leo', 'marco', 'sam'], share: 0.3 })
  }
  return out
}

// The digest of one meeting, as the server reads it from its transcript (meetinsights.js digest):
// the talk on a call split between you and the people who spoke (named by the call's video), some
// of it by someone not named; in a room without voices told apart, nobody's.
export function digestOf(m, how, seed) {
  const r = rand(seed)
  const people = m.event?.attendees || []
  const r2 = (x) => Math.round(x * 100) / 100
  const talk = m.seconds * (0.8 + r() * 0.1)
  const words = (s) => Math.round(s * (2.3 + r() * 0.5))
  const you = { s: 0, w: 0, q: 0, run: 0 }, others = { s: 0, w: 0 }, unknown = { s: 0, w: 0 }
  const named = {}
  if (!how.room) {
    you.s = r2(talk * how.share * (0.85 + r() * 0.3)); you.w = words(you.s); you.q = Math.round((you.s / 60) * (0.4 + r() * 0.5)); you.run = r2(Math.min(you.s, 25 + r() * 70))
    const rest = talk - you.s
    const unnamed = rest * (0.05 + r() * 0.1)
    unknown.s = 0
    others.s = r2(rest); others.w = words(rest)
    const sp = how.speakers.map((k, i) => [k, (i === 0 ? 1.6 : 1) * (0.5 + r())])
    const all = sp.reduce((a, [, w]) => a + w, 0)
    for (const [k, w] of sp) { const s = r2(((rest - unnamed) * w) / all); named[how.short?.[k] || nameOf(k)] = { s, w: words(s) } }
  }
  const items = [...String(m.summary).matchAll(/^\s*[-*]\s*\[([ xX])\]\s*(.+)$/gm)].map((x) => {
    const o = /^([^:\n]{1,40}?)\s*:\s+(.+)$/.exec(x[2].trim())
    const who = o ? o[1].trim() : null
    return { who, text: o ? o[2].trim() : x[2].trim(), yours: !who || /^(you|me|i)$/i.test(who), done: x[1] !== ' ' }
  })
  return {
    id: m.id, title: m.title, start: m.startedAt, end: m.endedAt || null, seconds: Math.round(m.seconds || 0), kind: m.kind || 'general',
    event: m.event ? { title: m.event.title || null, start: m.event.start || null, end: m.event.end || null } : null,
    people, told: how.room ? 'room' : 'call', you, others, unknown, named, topics: how.topics.map((t) => ({ t, w: 3 })), items, summary: !!m.summary,
  }
}

// ---------- Names ----------
// As the server writes and compares them (notpeople.js, meetings.js sameName).
const EMAIL = /<?([^\s<>@,;]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,})>?/i
const nameParts = (s) => String(s || '').replace(EMAIL, '').toLowerCase().split(/[\s.,_-]+/).filter(Boolean)
const sameName = (a, b) => {
  const x = nameParts(a), y = nameParts(b)
  if (!x.length || !y.length) return false
  if ([...x].sort().join(' ') === [...y].sort().join(' ')) return true
  return x[0] === y[0] && (x.length === 1 || y.length === 1 || x[1][0] === y[1][0])
}
const partsOf = (s) => String(s).toLowerCase().replace(/\d+/g, '').split(/[\s.@_,-]+/).filter(Boolean)
const asWritten = (p) => (/^[a-z0-9._-]+$/.test(p) && /[._-]/.test(p) ? partsOf(p).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : p)
function variantOf(raw) {
  const s = String(raw || '').trim()
  const em = EMAIL.exec(s)
  const email = em ? em[1].toLowerCase() : null
  const name = (em ? s.replace(em[0], '').replace(/["']/g, '').trim() : s) || (email ? email.split('@')[0] : '')
  const parts = partsOf(name)
  if (!parts.length) return null
  return { key: [...parts].sort().join(' '), parts, display: asWritten(name), email }
}
const whole = (v) => v.parts.length >= 2 && v.parts[1].length >= 2
const fits = (short, full) => short.parts[0] === full.parts[0] && (short.parts.length === 1 || full.parts.slice(1).some((p) => p.startsWith(short.parts[1])))

// ---------- Series and kinds ----------
const GENERIC = new Set(['meeting', 'call', 'untitled', 'sync', 'chat', 'catch up', 'catchup', 'notes', 'recording', 'new meeting'])
const MONTHS = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\b/gi
const seriesName = (title) => {
  const s = String(title || '').toLowerCase().replace(MONTHS, ' ').replace(/\d+(st|nd|rd|th)?/g, ' ').replace(/[^\p{L}\s&+]/gu, ' ').replace(/\s+/g, ' ').trim()
  return s.length < 4 || GENERIC.has(s) ? null : s
}
const seriesKey = (d) => seriesName(d.title) || seriesName(d.event?.title)
function seriesIn(list) {
  const n = new Map()
  for (const d of list) { const s = seriesKey(d); if (s) n.set(s, (n.get(s) || 0) + 1) }
  return (d) => { const s = seriesKey(d); return s && n.get(s) >= 3 ? s : null }
}
const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|pm|gmx|fastmail|hey|zoho|yandex|mail|qq|163)\./i
const domainOf = (p) => { const d = /@([\w.-]+\.[a-z]{2,})\s*>?$/i.exec(String(p || ''))?.[1]?.toLowerCase(); return d && !FREE_MAIL.test(d) ? d : null }
function ownDomains(list) {
  const seen = new Map()
  let withAny = 0
  for (const d of list) {
    const ds = new Set(d.people.map(domainOf).filter(Boolean))
    if (ds.size) withAny++
    for (const x of ds) seen.set(x, (seen.get(x) || 0) + 1)
  }
  return new Set([...seen].filter(([, n]) => n >= 3 && n / withAny >= 0.4).map(([x]) => x))
}
const KIND_ORDER = ['one_on_one', 'customer', 'standup', 'interview', 'brainstorm', 'recurring', 'group', 'other']
function othersIn(d) {
  const out = [...d.people]
  for (const n of Object.keys(d.named)) if (!out.some((p) => sameName(p, n))) out.push(n)
  return out
}
function kinder(list, seriesOf) {
  const ours = ownDomains(list)
  return (d) => {
    if (['interview', 'standup', 'brainstorm', 'customer', 'one_on_one'].includes(d.kind)) return d.kind
    if (d.people.some((p) => { const x = domainOf(p); return x && !ours.has(x) })) return 'customer'
    const n = othersIn(d).length
    if (n === 1) return 'one_on_one'
    if (seriesOf(d)) return 'recurring'
    return n >= 2 ? 'group' : 'other'
  }
}

// ---------- Adding up ----------
const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d }
const weekOf = (t) => { const d = dayStart(t); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d }
const startOf = (d) => Date.parse(d.start)
const endOf = (d) => (d.end ? Date.parse(d.end) : startOf(d) + d.seconds * 1000)
const knownTalk = (d) => d.told === 'call' || d.told === 'voices'
const talkOf = (d) => d.you.s + d.others.s + d.unknown.s
const r2 = (x) => Math.round(x * 100) / 100
const sum = (arr, f) => arr.reduce((a, d) => a + f(d), 0)

function signalsOf(these) {
  const told = these.filter(knownTalk)
  const timed = these.filter((d) => d.event?.end && d.event?.start)
  const byDay = new Map()
  for (const d of [...these].sort((a, b) => startOf(a) - startOf(b))) { const k = ymd(new Date(startOf(d))); byDay.set(k, [...(byDay.get(k) || []), d]) }
  let packed = 0
  for (const ds of byDay.values()) {
    let row = 1, most = 1
    for (let i = 1; i < ds.length; i++) { row = startOf(ds[i]) - endOf(ds[i - 1]) < 5 * 60e3 ? row + 1 : 1; most = Math.max(most, row) }
    if (most >= 3) packed++
  }
  const mine = these.flatMap((d) => d.items.filter((x) => x.yours))
  return {
    questions: { n: sum(told, (d) => d.you.q), meetings: told.length },
    longest: { s: told.length ? r2(sum(told, (d) => d.you.run) / told.length) : 0, meetings: told.length },
    ranOver: { n: timed.filter((d) => endOf(d) - Date.parse(d.event.end) > 5 * 60e3).length, of: timed.length },
    backToBack: { days: packed },
    followed: { done: mine.filter((x) => x.done).length, of: mine.length },
  }
}
function heatOf(these) {
  const cells = new Map()
  for (const d of these) {
    let t = startOf(d)
    const end = t + Math.min(12 * 3600, Math.max(60, d.seconds)) * 1000
    while (t < end) {
      const x = new Date(t)
      const k = ((x.getDay() + 6) % 7) * 24 + x.getHours()
      const next = new Date(x); next.setMinutes(60, 0, 0)
      const upto = Math.min(end, next.getTime())
      const c = cells.get(k) || [Math.floor(k / 24), k % 24, 0, 0, null]
      c[2] += (upto - t) / 1000
      if (c[4] !== d.id) { c[3]++; c[4] = d.id }
      cells.set(k, c)
      t = upto
    }
  }
  return [...cells.values()].map(([w, h, s, n]) => [w, h, Math.round(s), n]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

// digests(): the meetings' digests as they stand (archived ones left out); terms: meeting memory's
// names with their notes (what someone is); me: your name.
export function createInsights({ digests, terms = () => [], me = () => '' }) {
  const isMe = (raw) => /\((me|you)\)/i.test(String(raw || '')) || (!!me() && sameName(raw, me()))

  function people(ds = digests()) {
    const vars = new Map()
    const note = (raw, id, how) => {
      const v = variantOf(raw)
      if (!v || isMe(raw)) return null
      const x = vars.get(v.key) || { v, names: new Map(), emails: new Set(), meetings: new Map() }
      vars.set(v.key, x)
      x.names.set(v.display, (x.names.get(v.display) || 0) + 1)
      if (v.email) x.emails.add(v.email)
      const m = x.meetings.get(id) || {}
      m[how] = true
      x.meetings.set(id, m)
      return v
    }
    const inMeeting = new Map()
    for (const d of ds) {
      const here = []
      for (const p of d.people) { const v = note(p, d.id, 'invited'); if (v) here.push(v) }
      for (const n of Object.keys(d.named)) { const v = note(n, d.id, 'spoke'); if (v) here.push(v) }
      inMeeting.set(d.id, here)
    }
    const up = new Map([...vars.keys()].map((k) => [k, k]))
    const root = (k) => { while (up.get(k) !== k) k = up.get(k); return k }
    const join = (a, b) => { if (!vars.has(a) || !vars.has(b)) return; const ra = root(a), rb = root(b); if (ra !== rb) up.set(rb, ra) }
    const byEmail = new Map()
    for (const [k, x] of vars) for (const e of x.emails) { if (byEmail.has(e)) join(byEmail.get(e), k); else byEmail.set(e, k) }
    for (const here of inMeeting.values()) {
      for (const s of here.filter((v) => !whole(v))) {
        const full = [...new Map(here.filter((v) => whole(v) && fits(s, v)).map((v) => [v.key, v])).values()]
        if (full.length === 1) join(full[0].key, s.key)
      }
    }
    const wholes = [...vars.values()].map((x) => x.v).filter(whole)
    for (const x of vars.values()) {
      if (whole(x.v)) continue
      const groups = new Set(wholes.filter((v) => fits(x.v, v)).map((v) => root(v.key)))
      if (groups.size === 1) join([...groups][0], x.v.key)
    }
    const byId = new Map(ds.map((d) => [d.id, d]))
    const groups = new Map()
    for (const k of vars.keys()) { const r = root(k); groups.set(r, [...(groups.get(r) || []), k]) }
    const seriesOf = seriesIn(ds)
    const month = (t) => { const d = new Date(t); return d.getFullYear() * 12 + d.getMonth() }
    const thisMonth = month(Date.now())
    const out = []
    for (const keys of groups.values()) {
      const xs = keys.map((k) => vars.get(k))
      const names = new Map()
      for (const x of xs) for (const [n, c] of x.names) names.set(n, (names.get(n) || 0) + c)
      const name = [...names].sort((a, b) => partsOf(b[0]).length - partsOf(a[0]).length || Number(/\p{Lu}/u.test(b[0])) - Number(/\p{Lu}/u.test(a[0])) || b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
      const id = [...keys].sort((a, b) => b.split(' ').length - a.split(' ').length || b.length - a.length || a.localeCompare(b))[0]
      const seen = new Map()
      for (const x of xs) for (const [mid, how] of x.meetings) seen.set(mid, { ...(seen.get(mid) || {}), ...how })
      const mine = [...seen.keys()].map((mid) => byId.get(mid)).filter(Boolean).sort((a, b) => String(b.start).localeCompare(String(a.start)))
      const variants = xs.map((x) => x.v)
      const theirs = (d) => Object.entries(d.named).filter(([n]) => variants.some((v) => v.key === variantOf(n)?.key)).reduce((a, [, x]) => ({ s: a.s + x.s, w: a.w + x.w }), { s: 0, w: 0 })
      const heard = mine.filter((d) => knownTalk(d) && theirs(d).s > 0)
      const talk = heard.reduce((a, d) => a + talkOf(d), 0)
      const said = heard.reduce((a, d) => a + theirs(d).s, 0)
      const about = terms().find((t) => t.note && variants.some((v) => whole(v) && sameName(t.term, v.display)))?.note || null
      const spark = [0, 0, 0, 0, 0, 0]
      for (const d of mine) { const i = 5 - (thisMonth - month(startOf(d))); if (i >= 0 && i < 6) spark[i]++ }
      const inSeries = new Map()
      for (const d of mine) { const k = seriesOf(d); if (k) { const x = inSeries.get(k) || { title: d.title, n: 0 }; x.n++; inSeries.set(k, x) } }
      const often = [...inSeries.values()].sort((a, b) => b.n - a.n)[0] || null
      out.push({
        id, name, keys, emails: [...new Set(xs.flatMap((x) => [...x.emails]))], also: [...names.keys()].filter((n) => n !== name), about,
        meetingIds: mine.map((d) => d.id), meetings: mine.length, last: mine[0]?.start || null, first: mine.at(-1)?.start || null, seconds: mine.reduce((a, d) => a + d.seconds, 0),
        recent: mine.filter((d) => Date.now() - startOf(d) < 30 * DAY).length, spark, series: often && often.n >= 2 ? often.title : null,
        share: heard.length ? { pct: talk ? Math.round((said / talk) * 100) : 0, s: Math.round(said), meetings: heard.length } : null,
        topics: null, variants, _mine: mine, _seen: seen, _theirs: theirs,
      })
    }
    const nameWords = new Set(out.flatMap((p) => p.variants.flatMap((v) => v.parts)).concat(partsOf(me())))
    for (const p of out) {
      const count = new Map()
      for (const d of p._mine) for (const tp of d.topics) { const k = tp.t.toLowerCase(); if (partsOf(tp.t).every((w) => nameWords.has(w))) continue; const c = count.get(k) || { t: tp.t, n: 0, w: tp.w }; c.n++; count.set(k, c) }
      const picked = []
      for (const x of [...count.values()].sort((a, b) => b.n - a.n || b.w - a.w || a.t.localeCompare(b.t))) {
        const ws = partsOf(x.t)
        if (picked.length < 4 && !picked.some((y) => ws.every((w) => partsOf(y).includes(w)) || partsOf(y).every((w) => ws.includes(w)))) picked.push(x.t)
      }
      p.topics = picked
    }
    out.sort((a, b) => b.meetings - a.meetings || String(b.last).localeCompare(String(a.last)) || a.name.localeCompare(b.name))
    return { people: out, meetings: ds.length, list: ds }
  }
  const shown = ({ variants: _v, _mine, _seen, _theirs, keys: _k, ...p }) => p

  // The demo's calendar for the next 30 days, with who each of its meetings invites.
  const INVITED = { 'Team standup': TEAM, 'Design review: orders page': ['sam', 'priya', 'ana'], '1:1': ['dana'], 'Demo day': [...TEAM, 'ana', 'leo', 'omar', 'lucia', 'ben'], 'Release check-in': ['priya', 'marco', 'dana', 'grace'] }
  const upcoming = (now = Date.now()) => calendarRange(ymd(new Date(now)), ymd(new Date(now + 30 * DAY))).events
    .filter((e) => !e.canceled && !e.allDay && Date.parse(e.end) > now).map((e) => ({ ...e, attendees: (INVITED[e.title] || []).map(nameOf) }))
  const nextWith = (p, events) => events.filter((e) => e.attendees.some((a) => p.keys.includes(variantOf(a)?.key))).sort((a, b) => a.start.localeCompare(b.start))[0] || null

  function insights({ days = 90, kind = 'all', now = Date.now() } = {}) {
    const list = digests()
    const span = days === 'all' ? null : Math.max(1, Math.min(3660, Number(days) || 90))
    const daysBack = (t, n) => { const d = dayStart(t); d.setDate(d.getDate() - n); return d.getTime() }
    const from = span ? daysBack(now, span - 1) : -Infinity
    const at = startOf
    const seriesOf = seriesIn(list)
    const kindOf = kinder(list, seriesOf)
    const inRange = list.filter((d) => at(d) >= from && at(d) <= now)
    const kinds = KIND_ORDER.map((id) => ({ id, n: inRange.filter((d) => kindOf(d) === id).length })).filter((k) => k.n)
    const these = inRange.filter((d) => kind === 'all' || kindOf(d) === kind).sort((a, b) => at(a) - at(b))
    const prevFrom = span ? daysBack(from, span) : null
    const prev = span ? list.filter((d) => at(d) >= prevFrom && at(d) < from && (kind === 'all' || kindOf(d) === kind)) : null
    const told = these.filter(knownTalk)
    const untold = { room: these.filter((d) => d.told === 'room').length, noyou: these.filter((d) => d.told === 'noyou').length, silent: these.filter((d) => d.told === 'silent').length }
    const start = span ? from : these.length ? dayStart(at(these[0])).getTime() : dayStart(now).getTime()
    const weeks = []
    for (const w = weekOf(start); w.getTime() <= now && weeks.length < 530; w.setDate(w.getDate() + 7)) weeks.push({ week: ymd(w), n: 0, seconds: 0, rec: 0, recN: 0, you: 0, talk: 0, words: 0, heard: 0 })
    const byWeek = new Map(weeks.map((w) => [w.week, w]))
    for (const d of these) {
      const w = byWeek.get(ymd(weekOf(at(d))))
      if (!w) continue
      w.n++; w.seconds += d.seconds
      if (seriesOf(d)) { w.rec += d.seconds; w.recN++ }
      if (knownTalk(d)) { w.you += d.you.s; w.talk += talkOf(d); w.words += d.you.w; w.heard += d.others.w + d.unknown.w }
    }
    for (const w of weeks) { w.you = r2(w.you); w.talk = r2(w.talk) }
    const byKind = KIND_ORDER.map((id) => {
      const ds = told.filter((d) => kindOf(d) === id)
      return { id, n: ds.length, you: r2(sum(ds, (d) => d.you.s)), talk: r2(sum(ds, talkOf)) }
    }).filter((k) => k.n)
    const weekdays = Array.from({ length: 7 }, () => ({ s: 0, n: 0, days: 0 }))
    for (const d of these) { const w = weekdays[(new Date(at(d)).getDay() + 6) % 7]; w.s += d.seconds; w.n++ }
    for (let x = new Date(start), i = 0; x.getTime() <= now && i < 4000; x.setDate(x.getDate() + 1), i++) weekdays[(x.getDay() + 6) % 7].days++
    const onDay = new Map()
    for (const d of these) { const k = ymd(new Date(at(d))); const x = onDay.get(k) || { date: k, seconds: 0, n: 0 }; x.seconds += d.seconds; x.n++; onDay.set(k, x) }
    const busiest = [...onDay.values()].sort((a, b) => b.seconds - a.seconds || a.date.localeCompare(b.date))[0] || null
    const bySeries = new Map()
    for (const d of these) {
      const k = seriesOf(d)
      if (!k) continue
      const x = bySeries.get(k) || { key: k, titles: new Map(), n: 0, seconds: 0, last: null, id: null, people: new Set() }
      x.n++; x.seconds += d.seconds
      x.titles.set(d.title, (x.titles.get(d.title) || 0) + 1)
      if (!x.last || d.start > x.last) { x.last = d.start; x.id = d.id }
      for (const p of othersIn(d)) { const v = variantOf(p); if (v && !isMe(p)) x.people.add(v.key) }
      bySeries.set(k, x)
    }
    const series = [...bySeries.values()].sort((a, b) => b.seconds - a.seconds || b.n - a.n).map((x) => ({
      key: x.key, title: [...x.titles].sort((a, b) => b[1] - a[1])[0][0], n: x.n, seconds: x.seconds, last: x.last, id: x.id, people: x.people.size,
    }))
    const inSeries = these.filter((d) => seriesOf(d))
    const ppl = people(list)
    const byId = new Map(these.map((d) => [d.id, d]))
    const met = ppl.people.map((p) => {
      const ds = p.meetingIds.map((x) => byId.get(x)).filter(Boolean)
      return { id: p.id, name: p.name, n: ds.length, s: sum(ds, (d) => d.seconds), last: ds[0]?.start || null, share: p.share, first: p.first }
    }).filter((p) => p.n)
    const top = [...met].sort((a, b) => b.s - a.s || b.n - a.n || a.name.localeCompare(b.name)).slice(0, 8).map(({ first: _f, ...p }) => p)
    const totals = (ds) => {
      const k = ds.filter(knownTalk)
      const ids = new Set(ds.map((d) => d.id))
      return {
        meetings: ds.length, seconds: sum(ds, (d) => d.seconds), rec: sum(ds.filter((d) => seriesOf(d)), (d) => d.seconds),
        talk: { you: r2(sum(k, (d) => d.you.s)), all: r2(sum(k, talkOf)), told: k.length }, signals: signalsOf(ds),
        people: ppl.people.filter((p) => p.meetingIds.some((x) => ids.has(x))).length,
      }
    }
    return {
      days: span || 'all', from: ymd(new Date(start)), kind,
      total: list.length, archived: 0, recording: 0, reread: 0, failed: 0, kinds,
      meetings: these.length, seconds: sum(these, (d) => d.seconds),
      prev: prev ? totals(prev) : null,
      talk: { you: r2(sum(told, (d) => d.you.s)), others: r2(sum(told, (d) => d.others.s)), unknown: r2(sum(told, (d) => d.unknown.s)), told: told.length, untold },
      words: { you: sum(told, (d) => d.you.w), heard: sum(told, (d) => d.others.w + d.unknown.w) },
      weeks, byKind, signals: signalsOf(these), people: top, me: me() || null,
      met: { n: met.length, fresh: span ? met.filter((p) => p.first && Date.parse(p.first) >= from).length : null },
      heat: heatOf(these), weekdays, busiest,
      series: series.slice(0, 8),
      recurring: { n: inSeries.length, seconds: sum(inSeries, (d) => d.seconds), series: series.length },
      oneoff: { n: these.length - inSeries.length, seconds: sum(these, (d) => d.seconds) - sum(inSeries, (d) => d.seconds) },
    }
  }

  function list() {
    const { people: all, meetings: n } = people()
    const events = upcoming()
    return { people: all.map((p) => { const e = nextWith(p, events); return { ...shown(p), next: e ? { title: e.title, start: e.start } : null } }), meetings: n, calendar: { ok: true }, me: me() || null }
  }

  function person(pid) {
    const { people: all, list: ds } = people()
    const p = all.find((x) => x.id === pid || x.keys.includes(pid))
    if (!p) throw Object.assign(new Error('No such person in your meetings'), { status: 404 })
    const named = (text) => p.variants.some((v) => whole(v) && new RegExp(`(?<![\\p{L}])${v.parts.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s.-]+')}(?![\\p{L}])`, 'iu').test(text))
    const items = new Map()
    for (const d of p._mine) {
      for (const x of d.items.filter((x) => !x.done && ((x.who && !x.yours && p.variants.some((v) => sameName(x.who, v.display))) || named(x.text)))) {
        const k = `${String(x.who || '').toLowerCase()}|${x.text.toLowerCase().replace(/\s+/g, ' ').trim()}`
        const whose = x.yours ? 'you' : x.who && p.variants.some((v) => sameName(x.who, v.display)) ? 'them' : 'other'
        if (items.has(k)) items.get(k).meetings++
        else items.set(k, { text: x.text, who: x.who, yours: x.yours, whose, meeting: { id: d.id, title: d.title, start: d.start }, meetings: 1 })
      }
    }
    const seriesOf = seriesIn(ds)
    const now = new Date()
    const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1); return { month: ymd(d).slice(0, 7), n: 0, seconds: 0 } })
    const byMonth = new Map(months.map((m) => [m.month, m]))
    let before = 0
    for (const d of p._mine) { const m = byMonth.get(ymd(new Date(startOf(d))).slice(0, 7)); if (m) { m.n++; m.seconds += d.seconds } else if (startOf(d) < now) before++ }
    const e = nextWith(p, upcoming())
    return {
      ...shown(p),
      meetingsList: p._mine.map((d) => { const s = p._theirs(d).s; const talk = talkOf(d); return { id: d.id, title: d.title, start: d.start, seconds: d.seconds, series: seriesOf(d), how: p._seen.get(d.id), pct: knownTalk(d) && s > 0 && talk ? Math.round((s / talk) * 100) : null } }),
      months, before,
      items: [...items.values()],
      next: e ? { title: e.title, start: e.start, attendees: e.attendees } : null,
      calendar: { ok: true },
      written: p.variants.map((v) => ({ key: v.key, name: v.display })),
      others: all.filter((x) => x.id !== p.id).map((x) => ({ id: x.id, name: x.name, meetings: x.meetings, last: x.last, also: x.also, emails: x.emails })),
    }
  }

  return { insights, list, person, people: () => people().people.map(shown) }
}
