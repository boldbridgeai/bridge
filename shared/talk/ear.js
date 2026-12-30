// What's said of an answer, written for the ear: whole sentences, one at a time, as they're finished,
// with what a person would never read out left to the card (code, tables, links' addresses, hashes, pane
// ids, a list after its first few), and the rest said the way they'd say it: "3.31.0-beta.2" is "3
// point 31 beta 2", `fix-talk` "fix talk", src/voice/talk.js "talk JS", "2h 14m" "2 hours 14 minutes".
// The words themselves are only put another way in English; in other languages what can't be read is
// taken out and the rest is said as it's written. No browser or server here (tests: voice-chief.mjs).

const LIST_SAID = 3 // items of one list said; the rest is in the card
const EXT = 'jsx?|tsx?|mjs|cjs|json|css|html?|py|rb|go|rs|swift|sh|ya?ml|toml|mdx?|txt|csv|pdf|png|jpe?g|gif|svg|sql|lock|log|docx?|xlsx?|pptx?|zip|plist|xml|mp[34]|mov|wav'
const FILE = new RegExp(`^(.*?)\\.(${EXT})(?::(\\d+)(?:[:-]\\d+)?)?$`, 'i')
// What a branch's name starts with, where that isn't said.
const BRANCH = /^(?:origin|upstream|feature|feat|fix|bugfix|hotfix|release|chore|docs|refactor|test|bridge|claude|codex|agent|user)\//i
const VERSION_WORD = 'version|release|node|macos|ios|ipados|safari|chrome|firefox|python|swift|react|electron|bridge ai'

// ---------- Where a sentence ends ----------
// Never the end, whatever comes next; and only the end when a capital (or nothing more) follows.
const NEVER = /(?:^|[\s("'])(?:e\.g|i\.e|vs|cf|mr|mrs|ms|dr|approx|fig|nos)\.$/i
const MAYBE = /(?:^|[\s("'])(?:etc|inc|ltd|co|corp|jr|sr|no|[ap]\.m|(?:[A-Z]\.)*[A-Z])\.$|…$|\.\.\.$/i
// The places in a line where its sentences end (after the full stop, and what closes it). done: nothing
// more is coming, so what's left is one too.
function ends(line, done) {
  const out = []
  for (const m of line.matchAll(/[.!?…]+["'”’)\]*_`]*(?=\s|$)/g)) {
    const end = m.index + m[0].length
    const next = line.slice(end).trimStart()
    const upto = line.slice(0, m.index + m[0].match(/^[.!?…]+/)[0].length)
    if (NEVER.test(upto) || /^\s*\d+\.$/.test(upto)) continue
    if (!next && !done) { if (/\s$/.test(line) && !MAYBE.test(upto)) out.push(end); continue }
    if (next && MAYBE.test(upto) && !/^["'“‘(*_`]*\p{Lu}/u.test(next)) continue
    out.push(end)
  }
  if (done && line.slice(out.at(-1) || 0).trim()) out.push(line.length)
  return out
}

// ---------- The answer so far, as sentences to say ----------
// text: the answer as it's been written so far. done: that's all of it. → { say: [{ text, para }],
// left }: the sentences finished so far (the same ones, in the same order, as more is written); para:
// it starts a new thought, so the pause before it is longer; left: something in it isn't read out.
export function spoken(text, { done = true, lang = 'en' } = {}) {
  const lines = String(text || '').replace(/\r/g, '').split('\n')
  const say = []
  let left = false
  let fence = null
  let items = 0
  let para = false
  lines.forEach((raw, i) => {
    const whole = done || i < lines.length - 1
    const f = raw.match(/^\s*(```+|~~~+)/)
    if (f) { if (!fence) { fence = f[1][0]; left = true } else if (f[1][0] === fence) fence = null; para = true; return }
    if (fence) return
    if (!raw.trim()) { para = true; return }
    // (Until its line is whole, one that starts like a table, a list or a fence isn't known yet.)
    if (/^\s*[|`~]/.test(raw) && (/^\s*\|/.test(raw) || !whole)) { if (/^\s*\|/.test(raw)) left = true; if (/^\s*\|/.test(raw) || /^\s*(`{1,3}|~{1,3})$/.test(raw)) return }
    if (/^\s*(?:[-*_]\s*){3,}$/.test(raw)) { para = true; return }
    let line = raw
    const item = raw.match(/^\s*(?:[-*•‣–]|\d{1,2}[.)])\s+(?:\[[ xX]\]\s+)?/)
    if (item) {
      items++
      if (items > LIST_SAID) { left = true; return }
      line = raw.slice(item[0].length)
    } else if (!whole && /^\s*(?:[-*•‣–]|\d{1,2}[.)]?)\s*$/.test(raw)) return
    else items = 0
    const heading = /^\s{0,3}#{1,6}\s+/.test(line)
    line = line.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/^\s*>\s?/, '')
    // The text of a line with a mark still open (`code, **bold) waits for the rest of it.
    let at = 0
    for (const end of ends(line, whole)) {
      const piece = line.slice(at, end)
      if (!whole && (piece.split('`').length % 2 === 0)) break
      at = end
      const r = earWords(piece, lang)
      left ||= r.left
      if (!/[\p{L}\p{N}]/u.test(r.text)) continue
      say.push({ text: closed(r.text), para: para && say.length > 0 })
      para = false
    }
    if (heading) para = false
  })
  return { say, left }
}
// A sentence ends as one: "Two things:" and "payments agent" read as unfinished otherwise.
const closed = (s) => (/[.!?…]["'”’)]*$/.test(s) ? s.replace(/(?:…|\.{2,})(["'”’)]*)$/, '.$1') : `${s.replace(/[\s:;,–—-]+$/, '')}.`)

// All of it as one string, up to a length (whole sentences only), then where the rest is.
export function forEar(text, more = 'There\'s more in the chat.', { lang = 'en', max = 600 } = {}) {
  const { say, left } = spoken(text, { lang })
  let s = ''
  for (const x of say) {
    if (s && s.length + x.text.length + 1 > max) return [s, more].filter(Boolean).join(' ')
    s += `${s ? ' ' : ''}${x.text}`
  }
  return left && s ? [s, more].filter(Boolean).join(' ') : s
}

// ---------- One sentence, the way a person says it ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const HASH = '\u0001'
const s1 = (n, one, many = `${one}s`) => `${n} ${Number(String(n).replace(/,/g, '')) === 1 ? one : many}`
const UNITS = { KB: 'kilobyte', kB: 'kilobyte', MB: 'megabyte', GB: 'gigabyte', TB: 'terabyte', ms: 'millisecond', s: 'second', sec: 'second', secs: 'second', m: 'minute', min: 'minute', mins: 'minute', h: 'hour', hr: 'hour', hrs: 'hour', d: 'day', px: 'pixel' }
const BIG = { k: 'thousand', K: 'thousand', M: 'million', B: 'billion' }

const isHash = (x) => /^[0-9a-f]{7,40}$/.test(x) && /\d/.test(x) && /[a-f]/.test(x)
const isUuid = (x) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)
const isPane = (x) => /^(?:w\d+:p?\d+|%\d+)$/.test(x)
// A name made for a computer, as words: fix-talk, talkKeyNow, csv_export.
const words = (x) => x.replace(/^[._@-]+/, '').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/[_.\-/]+/g, ' ').trim().split(' ').map((w) => (/^[A-Z][a-z]/.test(w) ? w.toLowerCase() : w)).join(' ')
function version(x) {
  const m = x.match(/^(v)?(\d+)\.(\d+)(?:\.(\d+))?(?:[-.]?(alpha|beta|rc|nightly|dev|canary|next|pre)[.-]?(\d+)?)?$/i)
  if (!m || (!m[1] && m[4] == null && !m[5])) return null
  const pre = m[5] ? ` ${/^rc$/i.test(m[5]) ? 'RC' : m[5].toLowerCase()}${m[6] ? ` ${m[6]}` : ''}` : ''
  return `${m[1] ? 'version ' : ''}${m[2]}${m[4] && m[4] !== '0' ? ` point ${m[3]} point ${m[4]}` : m[3] === '0' ? (pre ? '' : ' point 0') : ` point ${m[3]}`}${pre}`
}
function file(x) {
  const m = x.match(FILE)
  if (!m || !m[1] || /\s/.test(x)) return null
  const name = m[1].split(/[\\/]/).pop()
  const ext = m[2].toLowerCase()
  const kind = /^(mdx?|txt|lock|log|ya?ml|toml)$/.test(ext) ? '' : ext === 'py' ? ' Python' : ext === 'go' ? ' Go' : ext === 'rs' ? ' Rust' : ext === 'swift' ? ' Swift' : ` ${ext.toUpperCase()}`
  return `${/^readme$/i.test(name) ? 'readme' : words(name)}${kind}${m[3] ? ` line ${m[3]}` : ''}`
}
// A word that isn't one: a path, a branch, a version, an id. null: said as it's written. code: it was
// written as code, so a plain-looking name is one too.
function token(x, code = false) {
  if (isUuid(x) || isHash(x)) return HASH
  if (isPane(x)) return ''
  const v = version(x)
  if (v) return v
  if (/^(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?$/.test(x)) return /^127\./.test(x) ? 'this computer' : 'an address'
  if (/^localhost:\d+$/.test(x)) return 'localhost'
  const slash = /[\\/]/.test(x)
  const pathy = slash && /[a-z]/i.test(x) && (/^(?:~|\.{1,2})?[\\/]/.test(x) || /^[A-Z]:\\/.test(x) || /^@[\w-]+\//.test(x) || BRANCH.test(x) || x.split(/[\\/]/).filter(Boolean).length > 2 || FILE.test(x) || code)
  const f = pathy || !slash ? file(x) : null
  if (f) return f
  if (pathy) return words(x.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '')
  if (/^@[\w-]+$/.test(x)) return x.slice(1)
  if (/^\w+(?:[-_]\w+){2,}$/.test(x) && x === x.toLowerCase() && /[a-z]/.test(x)) return words(x)
  if (/^[a-z\d]+(?:_[a-z\d]+)+$/i.test(x)) return words(x).toLowerCase()
  if (code && /^[\w.-]+$/.test(x) && /[a-z]/i.test(x)) return words(x)
  return null
}
const TOKENS = /(^|[\s("'“‘[])([^\s"'“”‘’()[\]]+?)([.,;:!?…"'”’)\]]*)(?=\s|$)/g
const tokens = (s) => s.replace(TOKENS, (all, pre, x, post) => { const r = token(x); return r == null ? all : `${pre}${r}${post}` })

// What was written as code: a name said as words; a short command as its words; anything longer isn't.
function code(x) {
  const s = x.trim()
  const one = token(s, true)
  if (one != null) return { text: one }
  if (/^[\w./:@=\s-]+$/.test(s) && s.length <= 40) return { text: tokens(s.replace(/(^|\s)--?(?=\w)/g, '$1')) }
  return { text: 'the code in the chat', left: true }
}

export function earWords(text, lang = 'en') {
  const en = String(lang).toLowerCase().startsWith('en')
  let left = false
  let s = String(text || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\^?\d+\]/g, '')
    .replace(/<\/?[a-z][^>\n]*>/gi, ' ')
    // Pane ids, as the Chief of Staff names agents: (w1:2), (%12), (pane 3), and as Talk's snapshot does, [w1:2].
    .replace(/\s*[([](?:pane\s+)?(?:w\d+:p?\d+|%\d+|pane \d+)[)\]]/g, '')
    .replace(/https?:\/\/[^\s)>\]]+/g, (u) => {
      const end = u.match(/[.,;:!?]+$/)?.[0] || ''
      const pr = u.match(/\/(pull|issues)\/(\d+)/)
      if (pr && en) return `${pr[1] === 'pull' ? 'PR' : 'issue'} ${pr[2]}${end}`
      left = true
      return `${en ? 'the link in the chat' : ''}${end}`
    })
  s = s.replace(/`+([^`]*)`+/g, (_, x) => { const r = en ? code(x) : { text: x }; left ||= !!r.left; return r.text })
    .replace(/(\*\*\*|\*\*|\*|~~|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(^|[\s(])_(?=\S)([^_\n]+?)(?<=\S)_(?=[\s.,;:!?)]|$)/g, '$1$2')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}✓✔✗✘•■□▪●○]/gu, (c) => (/[©®™]/.test(c) ? c : ''))
  if (en) s = english(s)
  else s = s.replace(TOKENS, (all, pre, x, post) => (isUuid(x) || isHash(x) || isPane(x) ? `${pre}${post}` : all))
  s = s.replace(/\(\s*[,;]?\s*\)/g, '')
    .replace(/\s*[→›»]\s*/g, en ? ' to ' : ', ')
    .replace(/\s+[–—]+\s+|\s+--?\s+|(?<=\w)—(?=\w)/g, ', ')
    .replace(/\s*[|·]\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?…])/g, '$1')
    .replace(/([,;:])(?:\s*[,;:])+/g, '$1')
    .replace(/[,;:]+([.!?])/g, '$1')
    .replace(/^[\s,;:.–—-]+/, '')
    .trim()
  // (It was a sentence's first word, and what's said in its place starts with a small letter.)
  if (/^[^\p{L}]*\p{Lu}/u.test(String(text))) s = s.replace(/^\p{Ll}/u, (c) => c.toUpperCase())
  return { text: s, left }
}

function english(text) {
  let s = text
    .replace(/\be\.g\.,?/gi, 'for example,').replace(/\bi\.e\.,?/gi, 'that is,').replace(/\bvs\.?(?=\s)(?!\s+Code\b)/gi, 'versus')
    .replace(/\betc\.(?=\s*$)/i, 'and so on.').replace(/\betc\.?/gi, 'and so on').replace(/\bapprox\.(?=\s)/gi, 'about')
    .replace(/\bw\/o\b/g, 'without').replace(/\bw\/(?=\s)/g, 'with')
    .replace(/\s*(?:->|=>|⇒)\s*/g, ' to ')
    .replace(/\s&\s/g, ' and ')
    // PR #42, #42, No. 7
    .replace(/\b(PRs?|pull requests?|issues?|MRs?)\s*#(\d+)/gi, '$1 $2').replace(/(^|[\s(])#(\d+)\b/g, '$1number $2').replace(/\bNo\.\s*(?=\d)/g, 'number ')
    // 2026-12-28; 2026-12-28 05:21
    .replace(/\b(20\d\d)-(\d\d)-(\d\d)(?:[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?Z?)?\b/g, (all, y, m, d, at) => (Number(m) >= 1 && Number(m) <= 12 ? `${MONTHS[m - 1]} ${Number(d)}${Number(y) === new Date().getFullYear() ? '' : `, ${y}`}${at ? ` at ${at}` : ''}` : all))
    .replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.?\s+(\d{1,2})\b/g, (all, m, d) => `${MONTHS.find((x) => x.startsWith(m.slice(0, 3)))} ${d}`)
    // 14:30 and 10:00 AM
    .replace(/\b([01]?\d|2[0-4]):([0-5]\d)(?::[0-5]\d)?(\s*(?:[ap]m\b|[ap]\.m\b\.?))?/gi, (all, h, m, half, at, whole) => {
      if (/[\w:.]$/.test(whole.slice(0, at)) || /^:?\d/.test(whole.slice(at + all.length))) return all
      const n = Number(h)
      const min = m === '00' ? '' : `:${m}`
      if (half) return `${n}${min} ${/p/i.test(half) ? 'PM' : 'AM'}${half.endsWith('.') && /^\s*$/.test(whole.slice(at + all.length)) ? '.' : ''}`
      if (n > 12 || n === 0) return `${n % 12 || 12}${min} ${n >= 12 && n < 24 ? 'PM' : 'AM'}`
      return min ? `${n}${min}` : `${n} o'clock`
    })
    .replace(/\b(\d{1,2})\s?(?:([ap])m\b|([ap])\.m\b\.?)/gi, (all, h, x, y, at, whole) => `${h} ${(x || y).toUpperCase()}M${all.endsWith('.') && /^\s*$/.test(whole.slice(at + all.length)) ? '.' : ''}`)
    // $3.2M, $450k, £12
    .replace(/([$€£])\s?(\d[\d,]*(?:\.\d+)?)\s?(k|K|M|B)\b/g, (all, c, n, u) => `${n} ${BIG[u]} ${c === '$' ? 'dollars' : c === '€' ? 'euros' : 'pounds'}`)
    // 3/10 tests, 10/12 passed
    .replace(/\b(\d+)\/(\d+)(?=\s+(?:\w+\s+)?(?:tests?|checks?|suites?|tasks?|steps?|files?|pass(?:ed|ing|es)?|done|green|failed|agents?|jobs?)\b)/gi, '$1 of $2')
  s = tokens(s)
    // The words around a hash that isn't said: "commit b4c6ffde", "(b4c6ffde)", "in a1b2c3d and d4e5f6a".
    .replace(new RegExp(`\\s*\\((?:commit\\s+|at\\s+)?${HASH}(?:[,\\s]+${HASH})*\\)`, 'gi'), '')
    .replace(new RegExp(`(?:commits?\\s+)?${HASH}(?:(?:,\\s*and\\s+|,\\s*|\\s+and\\s+)${HASH})+`, 'gi'), (m) => `${m.split(HASH).length - 1} commits`)
    .replace(new RegExp(`(?:\\b(?:the|a)\\s+)?(?:\\b(?:commit|sha|hash|revision|id)\\s+)?${HASH}`, 'gi'), 'the commit')
    .replace(new RegExp(`\\b(${VERSION_WORD})\\s+(\\d+)\\.(\\d+)\\b(?!\\.\\d|\\s+point)`, 'gi'), '$1 $2 point $3').replace(new RegExp(`\\b(${VERSION_WORD})\\s+version\\s+(?=\\d)`, 'gi'), '$1 ')
    // 2h 14m, 145 MB, 500 ms, 1.5s
    .replace(/\b(\d+)\s?d\s+(\d+)\s?h\b/g, (_, d, h) => `${s1(d, 'day')} ${s1(h, 'hour')}`)
    .replace(/\b(\d+)\s?h\s*(\d+)\s?m(?:in)?\b/g, (_, h, m) => `${s1(h, 'hour')} ${s1(Number(m), 'minute')}`)
    .replace(/\b(\d+)\s?m(?:in)?\s*(\d+)\s?s\b/g, (_, m, x) => `${s1(m, 'minute')} ${s1(Number(x), 'second')}`)
    .replace(/\b(\d[\d,]*(?:\.\d+)?)(\s?)(KB|kB|MB|GB|TB|ms|secs?|mins?|hrs?|px|[smhd])\b(?!\/)/g, (all, n, gap, u) => (gap && u.length === 1 ? all : s1(n, UNITS[u])))
    .replace(/\b(\d[\d,]*(?:\.\d+)?)([kKMB])\b/g, (_, n, u) => `${n} ${BIG[u]}`)
    .replace(/\b(\d+(?:\.\d+)?)x\b/g, (_, n) => `${n} times`)
    .replace(/(^|[\s(])[~≈]\s?(?=\d)/g, '$1about ').replace(/(^|[\s(])\+(?=\d)/g, '$1plus ').replace(/(^|[\s(])[-−](?=\d)/g, '$1minus ')
    .replace(/\s*(?:≥|>=)\s*(?=\d)/g, ' at least ').replace(/\s*(?:≤|<=)\s*(?=\d)/g, ' at most ')
    // Shouting and house style: TODO, BLOCKED, BR-451.
    .replace(/\bTODOs?\b/g, (x) => (x.endsWith('s') ? 'to-dos' : 'to-do')).replace(/\bREADME\b/g, 'readme')
    .replace(/\b(?!HTTPS|ASCII|JSONL)[A-Z]{5,}\b/g, (x) => x.toLowerCase())
    .replace(/\b([A-Z]{1,5})-(\d+)\b/g, '$1 $2')
  return s
}

// ---------- Pieces for the voice the computer makes ----------
// The sentences as the voice makes them, each on its own so the pause after it is ours: one of only a
// word ("Yes.") goes with the next, as a voice hurries it alone.
export function pieces(list, lang = 'en') {
  const out = []
  for (const x of (typeof list === 'string' ? spoken(list, { lang }).say : list)) {
    const last = out.at(-1)
    if (last && last.text.length < 10 && !x.para) last.text += ` ${x.text}`
    else out.push({ text: x.text, para: !!x.para })
  }
  return out
}

// ---------- The same words, for the voice that reads as a person does ----------
// Phonon (server/voicespeak.js) is given English as it's written, and says most of it well: "PR 684", "the API",
// "2:05 PM", "100%", "the 21st". Not all: some names it says as one odd word (macOS, userId), marks it has no sound for
// (# / _ ~), and a full stop inside a number or a name ends its sentence there (3.31.2, 12.5%, boldbridge.ai). Those
// are written out here, just before it's asked: what the page has of a sentence (what's been heard of it, what it
// was interrupted at) stays as it was. Each was found by making the sound of both and comparing them.
const LETTERS = new Set(['id', 'ids', 'url', 'urls', 'api', 'apis', 'ui', 'ux', 'ip', 'db', 'js', 'ts', 'css', 'html', 'cpu', 'gpu', 'pr', 'ci', 'os', 'ai', 'ssh', 'http', 'https', 'pdf', 'csv', 'mcp', 'cli'])
const lettered = (w) => { const m = LETTERS.has(w.toLowerCase()) && w.match(/^(ids|urls|apis)$/i) ? [w.slice(0, -1), "'s"] : LETTERS.has(w.toLowerCase()) ? [w, ''] : null; return m ? `${m[0].toUpperCase().split('').join(' ')}${m[1]}` : w.toLowerCase() }
const NAMES = [
  [/\bids?\b/g, lettered],
  [/\bAI\b/g, 'A I'], [/\bmacOS\b/g, 'mac O S'], [/\biPadOS\b/g, 'iPad O S'], [/\b(watch|tv|vision)OS\b/g, '$1 O S'],
  [/\bOpenAI\b/g, 'Open A I'], [/\bxAI\b/g, 'x A I'], [/\bGPT-?4o\b/g, 'GPT 4 oh'], [/\bNode\.js\b/gi, 'Node'], [/\b(Next|Vue|Three|Nuxt|Express)\.js\b/g, '$1 JS'],
  [/\bkubectl\b/gi, 'kube control'], [/\bk8s\b/gi, 'Kubernetes'], [/\bnginx\b/gi, 'engine X'], [/\bpnpm\b/gi, 'P N P M'], [/\bSQLite\b/gi, 'S Q lite'],
  [/\bVite\b/g, 'Veet'], [/\bGUI(s?)\b/g, 'gooey$1'], [/\bregex(?:es)?\b/gi, (x) => (/es$/i.test(x) ? 'reg exes' : 'reg ex')], [/\basync\b/gi, 'ay sink'], [/\bsrc\b/g, 'source'],
  [/\bstd(in|out)\b/g, 'standard $1'], [/\bstderr\b/g, 'standard error'], [/\bC\+\+/g, 'C plus plus'], [/\b([CF])#/g, '$1 sharp'],
]
const ODD = { ß: 'ss', Æ: 'Ae', æ: 'ae', Œ: 'Oe', œ: 'oe', Þ: 'Th', þ: 'th', Ð: 'D', ð: 'd', Đ: 'D', đ: 'd', Ł: 'L', ł: 'l', Ø: 'O', Ħ: 'H', ħ: 'h', ı: 'i' }
const digits = (x) => String(x).split('').join(' ')
// 1205 as an issue's number is: "12 oh 5"; five of them and more, one by one.
const numbered = (n) => (n.length <= 3 ? n : n.length > 4 ? digits(n) : n.endsWith('00') ? (n.endsWith('000') ? `${n[0]} thousand` : `${Number(n.slice(0, 2))} hundred`) : `${Number(n.slice(0, 2))} ${n[2] === '0' ? `oh ${n[3]}` : n.slice(2)}`)
const PER = { s: 'a second', sec: 'a second', second: 'a second', min: 'a minute', minute: 'a minute', h: 'an hour', hr: 'an hour', hour: 'an hour', d: 'a day', day: 'a day', week: 'a week', wk: 'a week', mo: 'a month', month: 'a month', yr: 'a year', year: 'a year' }
const COINS = { $: ['dollar', 'cent'], '€': ['euro', 'cent'], '£': ['pound', 'penny'] }
const some = (n, one, many = `${one}s`) => `${n} ${n === '1' ? one : many}`
export function aloud(text) {
  let s = String(text || '').normalize('NFC')
    .replace(/[“”„«»]/g, '"').replace(/[‘’]/g, "'").replace(/[\u00a0\u2009\u202f]/g, ' ')
    .replace(/https?:\/\/(?:www\.)?/gi, '')
    .replace(/\be\.g\.,?/gi, 'for example,').replace(/\bi\.e\.,?/gi, 'that is,').replace(/\betc\.?(?=[\s,;)]|$)/gi, (x, at, all) => (x.endsWith('.') && /^\s*$/.test(all.slice(at + x.length)) ? 'and so on.' : 'and so on'))
    .replace(/\bvs\.?(?=\s)(?!\s+Code\b)/g, 'versus').replace(/\bNo\.\s*(?=\d)/g, 'number ')
    .replace(/\bDr\.(?=\s+\p{Lu})/gu, 'Doctor').replace(/\bMr\.(?=\s)/g, 'Mister').replace(/\bMrs\.(?=\s)/g, 'Missus').replace(/\bMs\.(?=\s)/g, 'Miz')
    // U.S., a.m., J. Smith: the letters, with no full stop among them.
    .replace(/\b([ap])\.m\.?(?=$|[\s,;:)])/gi, (x, l, at, all) => `${l.toUpperCase()}M${x.endsWith('.') && /^\s*$/.test(all.slice(at + x.length)) ? '.' : ''}`)
    .replace(/\b(?:\p{Lu}\.){2,}/gu, (x, at, all) => `${x.replace(/\./g, ' ').trim()}${/^\s*$/.test(all.slice(at + x.length)) ? '.' : ''}`)
    .replace(/(^|\s)(\p{Lu})\.(?=\s+\p{Lu}\p{Ll})/gu, '$1$2')
  for (const [re, to] of NAMES) s = s.replace(re, to)
  s = english(s)
    // $3.40, €5, $3.2 million
    .replace(/([$€£])\s?(\d+(?:,\d{3})*)(?:\.(\d+))?(?:\s(thousand|million|billion|trillion)\b)?/g, (_, c, n, part, big) => {
      const [one, small] = COINS[c]
      if (big) return `${n}${part ? ` point ${digits(part)}` : ''} ${big} ${one}s`
      const cents = part && part.length === 2 ? String(Number(part)) : null
      if (part && !cents) return `${n} point ${digits(part)} ${one}s`
      const less = cents && cents !== '0' ? some(cents, small, small === 'penny' ? 'pence' : `${small}s`) : ''
      return less && n === '0' ? less : `${some(n, one)}${less ? ` and ${less}` : ''}`
    })
    // 14:05 and 2:05: "2 oh 5".
    .replace(/\b(\d{1,2}):([0-5]\d)\b(?!:?\d)/g, (_, h, m) => `${Number(h)}${m === '00' ? '' : m[0] === '0' ? ` oh ${m[1]}` : ` ${m}`}`)
    // 192.168.1.4, 12.5%, 0.25
    .replace(/\b\d+(?:\.\d+){2,}\b/g, (x) => x.split('.').join(' point '))
    .replace(/(\d)\.(\d+)/g, (_, a, b) => `${a} point ${b.length === 1 ? b : digits(b)}`).replace(/(^|\s)\.(\d+)\b/g, (_, a, b) => `${a}point ${digits(b)}`)
    .replace(/(\d)\s?%/g, '$1 percent')
    // PR 1205, issue #1205, number 1205, port 4747
    .replace(/\b(PRs?|MRs?|pull requests?|issues?|numbers?|tickets?|ports?|localhost|[A-Z]{2,5})([ -])#?(\d{4,})\b(?![,.]\d)/g, (_, w, gap, n) => `${w} ${numbered(n)}`)
    .replace(/(^|[\s(])#(\d+)\b/g, (_, a, n) => `${a}number ${numbered(n)}`)
    .replace(/\b(\d{1,4})\s?[-–]\s?(\d{1,4})\b(?!-)/g, (all, a, b) => (Number(a) < Number(b) ? `${a} to ${b}` : all))
    .replace(/\b([A-Z]{1,5})-(\d+)\b/g, '$1 $2')
    // tokens/s, 1/2, and/or
    .replace(/(?<=\p{L}|\d)\/([a-z]+)\b/giu, (all, u) => (PER[u] ? ` ${PER[u]}` : all))
    .replace(/\b1\/2\b/g, 'a half').replace(/\b1\/3\b/g, 'a third').replace(/\b1\/4\b/g, 'a quarter').replace(/\b3\/4\b/g, 'three quarters').replace(/(\d)\s?½/g, '$1 and a half').replace(/½/g, 'a half')
    .replace(/([\w-])@([\w-])/g, '$1 at $2')
    // boldbridge.ai, script.sh, .env
    .replace(/(\w)\.(com|org|net|io|dev|ai|co|app|sh|gov|edu)\b/gi, (_, a, x) => `${a} dot ${/^(?:com|org|net|dev|app|gov)$/i.test(x) ? x.toLowerCase() : x.toUpperCase().split('').join(' ')}`)
    .replace(/(^|[\s"(])\.(?=[a-z])/gi, '$1dot ').replace(/(\p{L})\.(?=\p{L})/gu, '$1 dot ')
    // userId, createdAt (never iPhone or eBay)
    .replace(/\b(?!i(?:Phone|Pad|Pod|OS|Mac|Cloud|Message)|eBay)[a-z]+(?:[A-Z][a-z\d]*)+\b/g, (x) => x.replace(/([a-z\d])([A-Z])/g, '$1 $2').split(' ').map(lettered).join(' '))
    .replace(/(^|[\s(])[~≈]\s?(?=\d)/g, '$1about ').replace(/(^|[\s(])<\s?(?=\d)/g, '$1under ').replace(/(^|[\s(])>\s?(?=\d)/g, '$1over ')
    .replace(/(^|\s)--?(?=[a-z])/gi, '$1')
    .replace(/\s*&\s*/g, ' and ').replace(/[ßÆæŒœÞþÐðĐđŁłØĦħı]/g, (c) => ODD[c]).replace(/[\u00c0-\u00de\u0100-\u024fëîïõùû]/g, (c) => c.normalize('NFD').replace(/\p{M}/gu, '')).replace(/\s?[µμ]s\b/g, ' microseconds').replace(/[µμ]/g, 'micro')
    .replace(/(?<=\d):(?=\d)/g, ' to ').replace(/:(?=\S)/g, ' ')
    // What's left that it has no sound for.
    .replace(/[^\p{L}\p{M}\p{N}\s.,;:!?'"%$€£()+=@°×÷±²≥≤–—…-]/gu, ' ')
    .replace(/[≤]/g, ' at most ').replace(/[€£]/g, ' ')
    .replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim()
  if (/^[^\p{L}\d]*\p{Lu}/u.test(String(text))) s = s.replace(/^\p{Ll}/u, (c) => c.toUpperCase())
  return s
}

// ---------- The same answer, shown in the card ----------
// As plain text: its words and lines as they're written, without Markdown's marks, links' addresses or pane ids.
export const forCard = (text) => String(text || '')
  .replace(/^\s*(?:```|~~~).*$/gm, '')
  .replace(/^\s{0,3}#{1,6}\s+/gm, '')
  .replace(/^(\s*)[-*•]\s+/gm, '$1• ')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\s*[([](?:pane\s+)?(?:w\d+:p?\d+|%\d+|pane \d+)[)\]]/g, '')
  .replace(/`+([^`\n]*)`+/g, '$1')
  .replace(/(\*\*\*|\*\*|~~|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
  .replace(/(^|[\s(])([*_])(?=\S)([^*_\n]+?)(?<=\S)\2(?=[\s.,;:!?)]|$)/gm, '$1$3')
  .replace(/\n{3,}/g, '\n\n')
  .trim()
