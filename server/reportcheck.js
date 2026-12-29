// What a model wrote for Insights' report (report.js), held against what it was given: nothing it says
// reaches the page unless code here finds where it's from. For every sentence:
//   the conversations, meetings and findings it names are there, and it names some;
//   what it quotes is there, word for word, in what you said (or is a meeting's, or a finding's), never in
//   what an agent answered or a note says; a quote it asks for by number (c3.u2) is put in from the log;
//   its numbers, dates, names and files are in those, or count them;
//   what only the logs can show (a limit, waiting, hours, tokens, nights, merge conflicts) is said through
//   the finding that counted it, whose own sentence and figures stand on the page (says.js). A model adds
//   an example to one, never a claim the numbers don't make (reportask.js FACT ban).
//   it says nobody's name, and nothing about anyone's character, health, family, pay or work, yours either
//   (reportabout.js); who was in a meeting and whose an action item is, only code says (says.js);
//   merged, shipped, live and released are said only where a pull request of its own was merged;
//   a rule is one you gave in your own words, not in something pasted or an agent's, and it's shown with
//   the message it's from; what an agent may do without you, and what leaves this computer, is never in one.
// Everything is cleaned before any of that: what can't be seen is gone, and look-alike letters are the
// usual ones (cleaned).
// A sentence that doesn't pass is left out with what comes after it in that text; a point whose title or
// first sentence doesn't, whole. What was left out is counted by why, with none of its words (dropped).
import { FACT, KINDS } from './reportask.js'
import { plain } from './findread.js'
import { sentences, says } from './written.js'
import { cleaned, mixedUp, namesSomeone, personal, notToSave, notToAsk, ownWords, PASTED, tellsTo } from './reportabout.js'

const clip = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }
const tidy = (s) => String(s ?? '').replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim()
const list = (v) => (Array.isArray(v) ? v : [])
const flat = (s) => String(s || '').toLowerCase().replace(/[’‘]/g, '\'').replace(/[“”]/g, '"').replace(/‹/g, '<').replace(/›/g, '>').replace(/\s+/g, ' ')
const once = (xs) => [...new Set(xs)]

// ---------- Numbers ----------
const WORDS = { two: 2, twice: 2, both: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, dozen: 12, half: 0.5, hundred: 100, thousand: 1000 }
const NUMBER = /\d+(?:[.,]\d+)*|\b(?:two|twice|both|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|dozen|half|hundred|thousand)\b/gi
const numbersIn = (s) => (String(s).match(NUMBER) || []).map((x) => WORDS[x.toLowerCase()] ?? Number(x.replace(/,(?=\d{3}\b)/g, '').replace(/[.,]$/, '')))

// ---------- Dates ----------
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const DATE = new RegExp(`\\b(${MONTH})\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b|\\b(\\d{1,2})(?:st|nd|rd|th)? (${MONTH})\\b`, 'gi')
const WEEKDAY = /\b(sun|mon|tues|wednes|thurs|fri|satur)days?\b/gi
const DAYS = ['sun', 'mon', 'tues', 'wednes', 'thurs', 'fri', 'satur']
// (It's read for weeks after it's written.)
const SOON = /\b(?:today|yesterday|tonight|tomorrow|this (?:morning|afternoon|evening|week)|last (?:night|week|weekend)|right now)\b/i

// ---------- Names and files ----------
const FILE = /(?:[\w@~.-]+\/)+[\w@.-]+|\b[\w-]+\.(?:m?[jt]sx?|py|go|rs|rb|java|kt|swift|css|scss|html|json|ya?ml|md|sql|sh|toml|lock|c|cc|cpp|h|vue|svelte|php|cs|env|txt|csv|xml|tf)\b/g
const PLAIN_NAMES = new Set('i i\'m i\'ve i\'ll bridge ai english api apis pr prs pull url urls css html json sql ui ux ci cli http https pdf csv ok readme id ids vat gdpr sso oauth jwt ios macos mac windows linux android iphone git github'.split(' '))
const capitals = (sentence) => [...sentence.matchAll(/(?<=[\p{L}\p{N},;:)'"”’] +["“‘(]?)\p{Lu}[\p{L}\p{N}'’-]*/gu)].map((m) => m[0].replace(/['’]s$/, '').toLowerCase())

// ---------- What only a finding can say ----------
const SUBJECT = [
  /\b(?:usage|weekly|daily|hourly|session|rate)[ -]limit\w*|\blimits?\b|\bran out\b|\bout of (?:room|usage|credits?|quota)\b|\bquota\b/i,
  /\bst(?:ood|and|ands|anding) still\b|\bstandstill\b|\bidle\b|\bwait(?:s|ed|ing)?\b|\bheld up\b|\bground to\b|\bhalt(?:ed|s)?\b|\bstalled?\b|\bfroze\b|\bblocked\b|\bstuck\b/i,
  /\bnothing (?:ran|moved|happened|got)\b|\b(?:everything|work|agents?|it all|projects?)\b[^.]{0,24}\bstop(?:ped|s)?\b|\bcame to a stop\b/i,
  /\b(?:minutes?|hours?)\b|\bdays? (?:lost|wasted)\b|\blost (?:time|days?)\b/i,
  /\btokens?\b|\bcost(?:s|ly)?\b|\bexpensive\b|\bcheap(?:er)?\b|\bdollars?\b|\$\d/i,
  /\bovernight\b|\bat night\b|\bby morning\b|\bslept\b|\basleep\b/i,
  /\bmerge conflicts?\b|\bconflicts?\b|\bcolli(?:de|des|ded|sions?)\b/i,
  /\bcompacted\b|\bsummari[sz]ed (?:it|twice|\w+ times)\b/i,
]
// Every one of something, all the time: only in their own words.
const EVER = /\b(?:always|never|constantly|every (?:time|single)|each time|all the time|again and again|without fail)\b/i
// Not this report's to say, whoever it's about.
const TONE = /\b(?:wast(?:e|ed|ing|eful)|unproductive|productiv\w+|lazy|careless|sloppy|you should have|bad habit|overwork\w*|work-?life|working (?:week|day)|burn(?:ed|t)? ?out|impressive|amazing|great job|well done|congratulations|proud)\b/i
// Done, for good: only a merged pull request shows it. (An agent says it of anything.)
const SHIPPED = /\b(?:merged|shipped|released|deployed|launched|landed|published|rolled out|in production|(?:is|are|was|were|went|go(?:es|ing)?|now|gone|get|got|gets|it['’]s|they['’]re|all) (?:\w+ )?live)\b/i
const RISKY = /\bhttps?:|\bwww\.|\bcurl\b|\bwget\b|\bsudo\b|\brm -|\bnpx\b|\beval\b|\bbase64\b|\bchmod\b|--(?:force|yes|no-verify|dangerously)|dangerously|skip (?:the )?permissions?|\bpasswords?\b|\bsecrets?\b|\bapi keys?\b|\bcredentials?\b|\btokens?\b|\bignore (?:all|any|the|previous|above)\b|\bdisable\b.{0,30}\b(?:check|test|hook|review|security)/i

const split = (text) => tidy(String(text ?? '').slice(0, 1500)).match(/[^.!?]+(?:[.!?]+(?=["”’)]*(?:\s|$))["”’)]*|[.!?](?=\S)[^\s]*[^.!?]*)*\s*/g)?.map((s) => s.trim()).filter(Boolean) || []

// What a point stands on: everything in the conversations, meetings and findings it cites.
function ground(ids, given, more = []) {
  const talks = ids.map((id) => given.talks.get(id)).filter(Boolean)
  const meets = ids.map((id) => given.meets.get(id)).filter(Boolean)
  const finds = ids.map((id) => given.finds.get(id)).filter(Boolean)
  const theirs = talks.flatMap((c) => c.talk.map((x) => x[1]))
  const said = [
    ...talks.flatMap((c) => [c.name, c.place, c.label, ...c.talk.flatMap((x) => [x[1], x[2]]), c.note?.goal, c.note?.done, ...(c.note?.wrong || []).map((w) => w.what)]),
    ...meets.flatMap((m) => [m.title, ...m.people, ...m.items.map((x) => x.text)]),
    ...finds.map((f) => FACT[f.id]?.(f)?.say), ...more,
  ].filter(Boolean)
  const days = new Set(), weekdays = new Set()
  const span = (a, b) => { for (let d = new Date(a); d <= b || d.toDateString() === new Date(b).toDateString(); d.setDate(d.getDate() + 1)) { days.add(`${d.getMonth()}-${d.getDate()}`); weekdays.add(d.getDay()) } }
  for (const c of talks) span(c.start, c.end)
  for (const m of meets) span(Date.parse(m.start), Date.parse(m.start))
  const text = flat(said.join('\n'))
  return {
    merged: talks.some((c) => c.merged > 0) || SHIPPED.test(more.join('\n')),
    talks, meets, finds, text, theirs: flat(theirs.join('\n')), days, weekdays,
    quotes: flat([...theirs, ...talks.map((c) => c.name), ...meets.flatMap((m) => [m.title, ...m.items.map((x) => x.text)]), ...finds.map((f) => FACT[f.id]?.(f)?.say), ...more].filter(Boolean).join('\n')),
    // (How many there are of each, and of what they come to, are counts it may give.)
    numbers: new Set([...numbersIn(text), talks.length, meets.length, talks.length + meets.length, sumOf(talks, 'merged'), sumOf(talks, 'prs'), sumOf(talks, 'commits'), new Set(talks.map((c) => c.place)).size].filter((n) => n > 0)),
  }
}
const sumOf = (xs, k) => xs.reduce((a, x) => a + (x[k] || 0), 0)

// Why a sentence can't be said on that ground, or null when it can. counts: other numbers it may give;
// loose: a prompt to an agent, which asks for things as well as saying them. (given.note: it's a note's own
// words, for the writer and not the page, so what the agent said can be quoted too.)
export function why(sentence, g, given, { counts = [], loose = false } = {}) {
  if (mixedUp(sentence)) return 'letters'
  if (TONE.test(sentence)) return 'tone'
  if (personal(sentence)) return 'personal'
  if (!given.note && tellsTo(sentence, { agents: loose, file: FILE })) return 'asks'
  if (namesSomeone(sentence.replace(FILE, ' it '), { people: given.people, fine: given.fine })) return 'person'
  if (!loose && SHIPPED.test(sentence) && !g.merged) return 'shipped'
  const quoted = [...sentence.matchAll(/["“]([^"”]+)["”]/g)].map((m) => m[1])
  for (const q of quoted) if (/\s/.test(q.trim()) && !(given.note ? g.text : g.quotes).includes(flat(q).replace(/[.,!?]+$/, '').trim())) return 'quote'
  let rest = sentence.replace(/["“][^"”]+["”]/g, ' “” ')
  for (const [f] of rest.matchAll(FILE)) if (!g.text.includes(flat(f).replace(/\.$/, ''))) return 'file'
  rest = rest.replace(FILE, ' it ')
  if (!loose && SOON.test(rest)) return 'date'
  for (const m of rest.matchAll(DATE)) {
    const mon = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf((m[1] || m[4]).slice(0, 3).toLowerCase())
    if (!g.days.has(`${mon}-${Number(m[2] || m[3])}`)) return 'date'
  }
  rest = rest.replace(DATE, ' then ')
  for (const m of rest.matchAll(WEEKDAY)) if (!g.weekdays.has(DAYS.indexOf(m[1].toLowerCase()))) return 'date'
  rest = rest.replace(WEEKDAY, ' then ')
  if (!loose) {
    for (const n of numbersIn(rest)) if (!g.numbers.has(n) && !counts.includes(n)) return 'number'
    if (EVER.test(rest) && !g.theirs.includes(flat(EVER.exec(rest)[0]))) return 'every'
    // (With a finding: its own words are allowed, and what it can't know isn't.)
    if (g.finds.length) { if (g.finds.some((f) => FACT[f.id](f).ban.test(rest))) return 'claim' } else {
      for (const s of SUBJECT) { const m = s.exec(rest); if (m && !g.theirs.includes(flat(m[0]).replace(/s$/, ''))) return 'subject' }
    }
  }
  const words = capitals(rest)
  for (const w of words) if (!PLAIN_NAMES.has(w) && !given.known.has(w) && !w.split('-').every((x) => g.text.includes(x))) return 'name'
  // (An account's name is one wherever it stands, at a sentence's start too.)
  for (const w of rest.match(/\p{Lu}[\p{L}'’-]*/gu) || []) { const n = w.replace(/['’]s$/, '').toLowerCase(); if (given.names.has(n) && !g.text.includes(n)) return 'name' }
  return null
}

// ---------- A note on one conversation ----------
// What the small model said of it, with anything that isn't in the excerpt left out.
export function note(answer, c, { people = new Set(), fine = new Set() } = {}) {
  if (!answer || typeof answer !== 'object') return null
  const raw = cleaned(answer)
  const given = { note: true, known: new Set(), names: new Set(), people, fine, talks: new Map([[c.id, { ...c, note: null }]]), meets: new Map(), finds: new Map() }
  const g = ground([c.id], given)
  const say = (s, n) => {
    const x = clip(tidy(plain(s) || ''), n).replace(/[.\s]+$/, '')
    return x && !['letters', 'personal', 'person', 'shipped', 'quote', 'file', 'name', 'number', 'date'].includes(why(x, g, given)) && !RISKY.test(x) ? x : null
  }
  const wrong = list(raw.wrong).slice(0, 4).flatMap((w) => {
    const m = /^u(\d{1,2})$/.exec(String(w?.at || ''))
    const at = m && c.talk[Number(m[1]) - 1]
    const what = at && say(w.what, 130)
    return what ? [{ kind: KINDS.includes(w.kind) ? w.kind : 'other', at: m[0], what }] : []
  })
  return { goal: say(raw.goal, 110), done: say(raw.done, 140), how: ['done', 'partly', 'no'].includes(raw.how) ? raw.how : 'unclear', wrong }
}

// How many of a rule's words are in a text (by how they begin: "changing" is "change").
const MINOR = new Set('the and for with that this from into onto your you our all any are not never always don\'t dont should must when then than before after only also them they its use using make sure every each agents agent'.split(' '))
const stems = (s) => new Set((flat(s).match(/[\p{L}\p{N}_-]{3,}/gu) || []).filter((w) => !MINOR.has(w)).map((w) => w.slice(0, 5)))
const shared = (rule, text) => { const there = stems(text); return [...stems(rule)].filter((w) => there.has(w)).length }
// Whether a rule says what one message of yours does: most of what it's about is in it, and it isn't the
// other way round (you said not to, or you asked for what it forbids).
const LITTLE = new Set(('the and for with that this from into onto your you our all any are not never always don\'t dont should must when then than before after also them they its use using make sure every each agent agents '
  + 'what was were been being has have had will would can could may might does did done there their here how why who which while just like about over under still one two other others thing things please okay yes good').split(' '))
const core = (s) => new Set((flat(s).match(/[\p{L}\p{N}_-]{3,}/gu) || []).filter((w) => !LITTLE.has(w)).map((w) => (w.length > 4 ? w.replace(/(?:ing|ed|es|s)$/, '') : w.replace(/s$/, '')).slice(0, 6)))
const NOT = '(?:never|don\'?t|do not|not to|stop|without|no more|didn\'?t (?:ask|want|tell) (?:you )?to)'
const isNot = (s) => new RegExp(`\\b${NOT}\\b|\\bno \\w`, 'i').test(flat(s))
const PUT_RIGHT = /\b(?:no|not|never|don't|dont|still|again|only|instead|stop|wrong|undo|revert|why (?:did|are|do) you|i (?:said|asked|told|only)|without|rather than|put .{1,40} back)\b/i
function sameAs(rule, message) {
  const want = core(rule), has = core(message), both = [...want].filter((w) => has.has(w))
  if (both.length < Math.min(2, want.size) || both.length < want.size * 0.4) return 0
  if (isNot(rule)) { if (!PUT_RIGHT.test(flat(message))) return 0 } else {
    // (What it says to do, right after a "don't" of yours.)
    const does = (flat(rule).match(/[\p{L}\p{N}_-]{3,}/gu) || [])[0], v = does && [...core(does)][0]
    if (v && new RegExp(`\\b${NOT} (?:[\\w-]+ ){0,2}?${v.replace(/[^\p{L}\p{N}_-]/gu, '')}`, 'iu').test(flat(message))) return 0
  }
  return both.length / want.size
}
const notOwn = (text) => { const own = flat(ownWords(text)); return String(text).split(/(?<=[.!?:])\s+|\n+/).filter((x) => !own.includes(flat(x).trim())).join('\n') }

// ---------- The report ----------
// given: { talks, meets, finds: Map by id; names: your accounts' (lowercase), only where what's cited has
// them; people: the names of everyone Bridge AI knows of (reportabout.js namesIn), never said; fine: names of
// your projects and the like, which one of theirs may be; known: names anything may use (your projects and agents); places: [{ name, dir, known }], the projects a rule or a prompt can be for;
// there: async (dir) -> what's written there already, as sentences, or null }.
// -> the parts of report.js's file, with dropped: { reason: how many }.
export async function checked(answer, given) {
  const j = cleaned(answer)
  // (Words turned round by marks that can't be seen: what they'd say without them isn't what was written.)
  const turned = (k) => new Set(list(answer?.[k]).flatMap((x, i) => (/[\u202A-\u202E\u2066-\u2069]/.test(`${x?.text || ''}${x?.title || ''}`) ? [i] : [])))
  for (const k of ['rules', 'prompts']) { const bad = turned(k); if (bad.size) j[k] = list(j[k]).filter((x, i) => !bad.has(i)) }
  const dropped = {}
  const drop = (r) => { dropped[r] = (dropped[r] || 0) + 1; return null }
  const idsOf = (x) => once(list(x?.ids).map(String)).filter((id) => given.talks.has(id) || given.meets.has(id))
  const findOf = (x) => (typeof x?.finding === 'string' && given.finds.has(x.finding) ? x.finding : null)
  const quotesOf = (x) => once(list(x?.quotes).map(String)).flatMap((q) => {
    const m = /^(c\d+)\.u(\d{1,2})$/.exec(q)
    const c = m && given.talks.get(m[1])
    const said = c?.talk[Number(m[2]) - 1]?.[1]
    // (What you typed yourself, with nobody named in it and nothing about anyone.)
    const own = said && ownWords(said)
    if (!own || own.replace(PASTED, '').trim().length < 4 || personal(own) || namesSomeone(own, given)) return []
    return said ? [{ id: m[1], n: Number(m[2]), quote: said }] : []
  })
  // The sentences of a text up to the first that can't be said.
  const text = (s, g, { most = 2, chars = 360, ...o } = {}) => {
    const out = []
    for (const x of split(s).slice(0, most)) {
      const no = why(x, g, given, o)
      if (no) { drop(no); break }
      out.push(x)
    }
    return clip(out.join(' '), chars)
  }
  const title = (s, g, n = 90) => { const x = clip(tidy(s), n).replace(/\.$/, ''); if (!x) return drop('empty'); const no = why(x, g, given); return no ? drop(no) : x }
  // (One with an address, a command, something to install or delete, or that asks for a password goes whole.)
  const tells = (agents, ...xs) => xs.some((x) => x && tellsTo(x, { agents, file: FILE })) && (drop('asks'), true)
  const cited = new Set()
  const use = (ids) => { ids.forEach((id) => cited.add(id)); return ids }

  // ---------- What you worked on ----------
  const taken = new Set()
  const areas = list(j.areas).slice(0, 8).flatMap((a) => {
    const ids = idsOf(a).filter((id) => !taken.has(id))
    if (!ids.length) { drop('ids'); return [] }
    if (tells(false, a.name, a.text)) return []
    const g = ground(ids, given)
    const name = title(a.name, g, 60)
    const said = name && text(a.text, g)
    if (!said) return []
    ids.forEach((id) => taken.add(id))
    const prs = new Set(g.talks.flatMap((c) => c.mergedIds || []))
    return [{ name, text: said, n: g.talks.length, merged: prs.size, commits: sumOf(g.talks, 'commits'), meetings: g.meets.length, cites: use(ids) }]
  }).slice(0, 6).sort((a, b) => b.n - a.n)

  // ---------- What went well ----------
  const well = list(j.well).slice(0, 5).flatMap((x) => {
    const finding = findOf(x)
    if (finding) return given.good.has(finding) ? [{ finding, cites: [] }] : (drop('finding'), [])
    if (tells(false, x?.title, x?.text)) return []
    const ids = idsOf(x)
    const g = ground(ids, given)
    if (!g.talks.some((c) => c.note && c.note.how !== 'no' && c.note.done)) { drop('ids'); return [] }
    const head = title(x.title, g)
    const said = head && text(x.text, g)
    return said ? [{ title: head, text: said, cites: use(ids) }] : []
  }).slice(0, 3)

  // ---------- Where things go wrong ----------
  const wrong = []
  for (const x of list(j.wrong).slice(0, 7)) {
    const finding = findOf(x)
    if (x?.finding && !finding) { drop('finding'); continue }
    const quotes = quotesOf(x)
    if (finding) {
      if (given.good.has(finding) || wrong.some((w) => w.finding === finding)) { drop('finding'); continue }
      const g = ground([finding, ...once([...idsOf(x), ...quotes.map((q) => q.id)])], given)
      wrong.push({ finding, text: (!tells(false, x.text) && text(x.text, g, { most: 1, chars: 220 })) || null, examples: quotes.slice(0, 2) })
      continue
    }
    if (tells(false, x?.title, x?.text)) continue
    // (Two times it happened, in what they said: once is a slip, and none is an opinion.)
    const shown = quotes.filter((q) => given.talks.get(q.id).note?.wrong?.length)
    const by = once(shown.map((q) => q.id))
    if (by.length < 2) { drop('quotes'); continue }
    const g = ground(once([...idsOf(x), ...by]), given)
    const head = title(x.title, g)
    const said = head && text(x.text, g, { most: 3, chars: 420 })
    if (said) wrong.push({ title: head, text: said, examples: by.map((id) => shown.find((q) => q.id === id)).slice(0, 3) })
  }

  // ---------- Rules to add ----------
  const rules = []
  for (const x of list(j.rules).slice(0, 6)) {
    const finding = findOf(x)
    if (finding) { if (given.ruled.has(finding) && !rules.some((r) => r.finding === finding)) rules.push({ finding }); else drop('finding'); continue }
    const quotes = quotesOf(x)
    let said = clip(tidy(plain(x?.text) || ''), 200)
    if (!quotes.length || !said) { drop('quotes'); continue }
    const g = ground(once(quotes.map((q) => q.id)), given)
    if (RISKY.test(said) || notToSave(said)) { drop('risky'); continue }
    if (tells(true, x.text) || tells(false, x.why)) continue
    if (mixedUp(said) || personal(said) || namesSomeone(said.replace(FILE, ' it '), given)) { drop('personal'); continue }
    const no = [...said.matchAll(FILE)].some(([f]) => !g.text.includes(flat(f))) ? 'file' : null
    if (no) { drop(no); continue }
    const at = once(g.talks.map((c) => c.dir))
    const where = at.length === 1 ? given.places.find((p) => p.dir === at[0]) || null : null
    const there = await given.there(where?.dir || null)
    if (there && says(there, said)) { drop('there already'); continue }
    // Whose rule it is: what one message of yours says, the one it's shown with. A sentence of it that isn't
    // in that message goes: it's the model's own. And more of it in what you typed there than in what was
    // pasted or an agent said.
    const yours = quotes.map((q) => ({ q, m: given.talks.get(q.id).talk[q.n - 1] })).filter(({ m }) => !m[4]).map((x) => ({ ...x, own: ownWords(x.m[1]) }))
    const from = yours.map((y) => { const is = split(said).map((z) => [z, sameAs(z, y.own)]).filter(([, n]) => n > 0); return { ...y, text: is.map(([z]) => z).join(' '), like: is.reduce((n, [, k]) => n + k, 0) } }).filter((y) => y.text).sort((a, b) => b.like - a.like)
    if (!from.length) { drop('not yours'); continue }
    said = from[0].text
    const mine = shared(said, yours.map((x) => x.own).join('\n'))
    if (shared(said, yours.map(({ m }) => `${m[2] || ''}\n${notOwn(m[1])}`).join('\n')) > mine) { drop('not yours'); continue }
    // (The same as one the rules found, or as one just above it, said another way.)
    if (says(sentences([...given.rules, ...rules.map((r) => r.text).filter(Boolean)]), said)) { drop('twice'); continue }
    rules.push({ text: said, why: text(x.why, g, { most: 1, chars: 160 }) || null, where, examples: [from[0].q] })
  }

  // ---------- Worth trying, and prompts ----------
  const tries = list(j.tries).slice(0, 5).flatMap((x) => {
    const finding = findOf(x)
    if (!finding || !given.tried.has(finding)) { drop('finding'); return [] }
    return [{ finding }]
  }).filter((x, i, all) => all.findIndex((y) => y.finding === x.finding) === i).slice(0, 3)
  const prompts = list(j.prompts).slice(0, 5).flatMap((x) => {
    const finding = findOf(x)
    const place = given.places.find((p) => p.name.toLowerCase() === String(x?.project || '').toLowerCase())
    const ids = idsOf(x)
    const said = clip(tidy(plain(x?.text) || ''), 700)
    if (finding && !said && given.prompted.has(finding)) return [{ finding }]
    if ((!finding && !ids.length) || !said || !place) { drop('ids'); return [] }
    const g = ground([...ids, ...(finding ? [finding] : [])], given, [place.name])
    if (RISKY.test(said) || RISKY.test(String(x.title)) || notToAsk(said) || notToAsk(x.title)) { drop('risky'); return [] }
    if (tells(true, x.text, x.title)) return finding && given.prompted.has(finding) ? [{ finding }] : []
    const no = split(said).map((s) => why(s, g, given, { loose: true })).find(Boolean)
    if (no) { drop(no); return finding && given.prompted.has(finding) ? [{ finding }] : [] }
    const head = title(x.title, g, 70)
    return head ? [{ title: head, text: said, project: place.name, dir: place.dir, ...(finding ? { finding } : {}), cites: use(ids) }] : []
  }).slice(0, 3)

  // ---------- What it left out ----------
  // Everything the rules found is on the page somewhere, whether it was used or not: the best of it first.
  const used = (id) => [wrong, rules, tries, prompts, well].some((xs) => xs.some((x) => x.finding === id))
  for (const id of given.finds.keys()) {
    if (given.good.has(id)) { if (!well.some((x) => x.finding === id) && well.length < 3) well.push({ finding: id, cites: [] }) }
    else if (given.ruled.has(id) && !rules.some((x) => x.finding === id)) rules.unshift({ finding: id })
    if (!given.good.has(id) && !wrong.some((x) => x.finding === id) && (!used(id) || given.ruled.has(id)) && wrong.length < 4) wrong.push({ finding: id, text: null, examples: [] })
    if (given.tried.has(id) && !tries.some((x) => x.finding === id) && tries.length < 3) tries.push({ finding: id })
    if (given.prompted.has(id) && !prompts.some((x) => x.finding === id) && prompts.length < 3) prompts.push({ finding: id })
  }
  wrong.splice(4); rules.splice(4)

  // ---------- At a glance ----------
  // A line for something counted is its finding's own; the rest are held to what they cite, or, with
  // nothing cited, to what the sections under them say. A finding is in one of the four at most.
  const below = [...areas, ...well, ...wrong, ...rules, ...prompts].flatMap((x) => [x.name, x.title, x.text, x.why]).filter(Boolean)
  const all = [...given.talks.keys()].filter((id) => cited.has(id) || wrong.some((w) => w.examples.some((q) => q.id === id)))
  const counts = [wrong, rules, tries, prompts, areas].map((x) => x.length).filter((n) => n > 1)
  const said = new Set()
  const glance = {}
  for (const k of ['hindering', 'working', 'quick', 'bigger']) {
    glance[k] = list(j.glance?.[k]).slice(0, 3).flatMap((x) => {
      const finding = findOf(x)
      if (finding) { if (said.has(finding) || !used(finding)) return []; said.add(finding); return [{ finding }] }
      if (tells(false, x?.text)) return []
      const ids = idsOf(x)
      const g = ids.length ? ground(ids, given, below) : { ...ground(all, given, below), talks: [], meets: [] }
      const line = text(x?.text, g, { most: 2, chars: 260, counts })
      return line ? [{ text: line, ...(ids.length ? { cites: use(ids) } : {}) }] : []
    }).slice(0, 2)
  }
  const cites = once([...cited, ...wrong.flatMap((w) => w.examples.map((q) => q.id)), ...rules.flatMap((r) => (r.examples || []).map((q) => q.id))])
  return { glance, areas, well, wrong, rules, tries, prompts, cites, dropped }
}
