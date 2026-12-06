// A message's excerpt: a line or two of what an agent (or a cloud task, or Chief of Staff) said, as
// plain words, wherever one shows instead of the whole message: Home's cards and Needs You, the
// agents' tiles and hover cards, the Agent Map's lines, History, Routines' runs, and what each
// computer sends as its agents' previews (server/transcripts.js preview, shared/cloud/follow.js).
// One rule for all of them, so none of them shows Markdown's marks:
//   - headings, quotes' >, list bullets and numbers, task boxes, rules: gone, the words kept;
//   - **bold**, *italics*, ~~struck~~, `code`: the words without the marks;
//   - a link: its words (a bare address stays as it is); a picture: its alt text;
//   - a table: "Table: " and its header's words ("Table: Roadmap, Feature, Aim."), its rows left out;
//   - a code block: what it is, "Code (bash, 3 lines)."
// Each paragraph, heading and list item ends as a sentence does, so the excerpt reads as the
// message's first sentences. A message already cut to one line by an older Bridge AI (a table's
// rows run together, "| Roadmap | Feature | Aim | |---|---|---| | 1 | …") is read the same way.
// Plain words come back as they went in: plainOf(plainOf(s)) is plainOf(s).

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/
const HEADING = /^ {0,3}#{1,6}(?:\s+|$)/
const QUOTE = /^ {0,3}>\s?/
const ITEM = /^\s*(?:[-*]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?/
const DELIM_CELL = /^\s*:?-+:?\s*$/
const TAGS = /<\/?(?:br|p|div|span|details|summary|b|i|em|strong|code|pre|sub|sup|kbd|u|s|del|ins|mark|small|img|a|ul|ol|li|table|thead|tbody|tr|td|th|h[1-6]|hr|blockquote|center|font)\b[^>\n]*>/gi
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' }
const END = /[.!?:;…。！？]["'”’)\]]*$/

// A table row's cells, without its outer pipes ("| a | b |" -> ["a", "b"]).
const cellsOf = (line) => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim())
const isDelim = (line) => line.includes('-') && /\||^\s*:?-+:?\s*$/.test(line) && cellsOf(line).every((c) => DELIM_CELL.test(c))
// What a table says in a line: its header's words, the first four of them.
function tableLine(head) {
  const words = head.map((c) => inline(c)).filter(Boolean)
  return words.length ? `Table: ${words.slice(0, 4).join(', ')}${words.length > 4 ? ', …' : ''}.` : 'Table.'
}

// A table already run into one line ("… out. | A | B | |---|---| | 1 | x | | 2 | y | Then …"): its
// header is the row just before the |---|---| with as many cells, its rows the ones after with as
// many, and a row cut short at the end (an older Bridge AI cut the message there) is left out.
function unfold(s) {
  for (let guard = 0; guard < 8; guard++) {
    const m = /\|((?:\s*:?-+:?\s*\|)+)/.exec(s)
    if (!m) return s
    const k = m[1].split('|').length - 1
    const before = s.slice(0, m.index).trimEnd()
    // The header: k + 1 pipes back from the delimiter row.
    let at = before.length
    let pipes = 0
    if (before.endsWith('|')) {
      for (let i = before.length - 1; i >= 0; i--) {
        if (before[i] === '|' && before[i - 1] !== '\\') { pipes++; at = i; if (pipes === k + 1) break }
      }
    }
    if (pipes !== k + 1) return s.slice(0, m.index) + s.slice(m.index + m[0].length) // no header: just the dashes gone
    const head = cellsOf(before.slice(at))
    let rest = s.slice(m.index + m[0].length)
    const row = new RegExp(`^\\s*\\|(?:[^|\\n]*\\|){${k}}`)
    for (let r = row.exec(rest); r; r = row.exec(rest)) rest = rest.slice(r[0].length)
    if (/^\s*\|/.test(rest) && (rest.match(/\|/g) || []).length <= k) rest = ''
    s = `${before.slice(0, at).trimEnd()} ${tableLine(head)} ${rest.trimStart()}`.trim()
  }
  return s
}

// The marks inside a line: links and pictures to their words, emphasis and code to their text.
function inline(s) {
  let x = String(s)
  if (x.includes('|') && x.includes('-')) x = unfold(x)
  return x
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
    .replace(TAGS, ' ')
    .replace(/!\[([^\]]*)\]\((?:[^()\s]|\([^)]*\))*(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/\[([^\]]+)\]\((?:[^()\s]|\([^)]*\))*(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/(`+)\s?([^`]|[^`][\s\S]*?[^`])\s?\1(?!`)/g, '$2')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(^|[^\w*\\])\*(?=[^\s*])([^*\n]*?[^\s*\\])\*(?![\w*])/g, '$1$2')
    .replace(/(^|[^\w\\])_(?=[^\s_])([^_\n]*?[^\s_\\])_(?!\w)/g, '$1$2')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
    .replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (_, e) => ENTITIES[e])
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

// The whole message, as plain words on one line.
export function plainOf(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  const parts = [] // { text, kind: 'para' | 'item' | 'head' | 'block' }
  let para = []
  const flush = () => { if (para.length) { const t = inline(para.join(' ')); if (t) parts.push({ text: t, kind: 'para' }); para = [] } }
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]
    const fence = FENCE.exec(line)
    if (fence) {
      flush()
      const close = new RegExp(`^ {0,3}${fence[1][0] === '`' ? '`' : '~'}{${fence[1].length},}\\s*$`)
      let n = 0
      while (i + 1 < lines.length && !close.test(lines[i + 1])) { i++; if (lines[i].trim()) n++ }
      i++ // its closing fence (or the end)
      parts.push({ text: `Code (${fence[2] ? `${fence[2]}, ` : ''}${n} line${n === 1 ? '' : 's'}).`, kind: 'block' })
      continue
    }
    while (QUOTE.test(line)) line = line.replace(QUOTE, '')
    if (!line.trim()) { flush(); continue }
    if (line.includes('|') && i + 1 < lines.length && isDelim(lines[i + 1].replace(QUOTE, ''))) {
      flush()
      const head = cellsOf(line)
      i++
      while (i + 1 < lines.length && lines[i + 1].replace(QUOTE, '').includes('|') && lines[i + 1].trim()) i++
      parts.push({ text: tableLine(head), kind: 'block' })
      continue
    }
    if (RULE.test(line)) { flush(); continue }
    if (HEADING.test(line)) {
      flush()
      const t = inline(line.replace(HEADING, '').replace(/\s+#+\s*$/, ''))
      if (t) parts.push({ text: t, kind: 'head' })
      continue
    }
    if (ITEM.test(line)) {
      flush()
      const t = inline(line.replace(ITEM, ''))
      if (t) parts.push({ text: t, kind: 'item' })
      continue
    }
    para.push(line)
  }
  flush()
  // Each part ends as a sentence would before the next: a heading with a colon, a list item that
  // has another after it with a semicolon, the rest with a full stop.
  return parts.map((p, i) => {
    const next = parts[i + 1]
    if (!next || END.test(p.text)) return p.text
    return p.text + (p.kind === 'head' ? ':' : p.kind === 'item' && next.kind === 'item' ? ';' : '.')
  }).join(' ')
}

// At most n characters of it, cut at a whole word with "…".
export function excerpt(text, n = 220) {
  const x = plainOf(text)
  if (x.length <= n) return x
  const c = x.slice(0, n)
  return `${(c.slice(0, c.lastIndexOf(' ')) || c).replace(/[\s,;:.-]+$/, '')}…`
}

// An agent's last message, whole: without the half word an older Bridge AI's cut can leave before
// its "…" (it cuts at 300 characters, so only a message that long is one it cut).
export const whole = (s) => {
  const x = plainOf(s)
  return x.endsWith('…') && x.length > 250 ? `${x.slice(0, -1).replace(/\s*\S*$/, '').replace(/[\s,;:.-]+$/, '')}…` : x
}
// A line or two of it that ends at a word: its first sentences, as many as fit in n characters
// (when that's at least half of them), else as many whole words as fit, and "…".
export function gist(s, n = 140) {
  const x = whole(s)
  if (x.length <= n) return x
  let out = ''
  for (const part of x.match(/.*?[.!?](?:\s+|$)|.+$/g) || []) {
    if (out.length + part.trimEnd().length > n) break
    out += part
  }
  if (out.trim().length >= n / 2) return out.trim()
  const c = x.slice(0, n + 1)
  return `${(c.slice(0, c.lastIndexOf(' ')) || c.slice(0, n)).replace(/[\s,;:.-]+$/, '')}…`
}
