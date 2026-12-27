// Words a model or a meeting wrote, for wherever they leave the page to: a note that's saved, a file that's
// exported, what an agent is given, what's copied. A notes app, Files or Studio shows the pictures a note
// names, and one from the web would tell its server the note was opened, with whatever its address
// carries. So the only pictures left are those written plainly and kept beside the note (or all in the
// text, data:); every other way of asking for one is taken apart, whichever program reads the note: its
// words stay, a link to it where it's on the web.

const FAR = /^(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i
const OURS = /^(?:data:image\/|bridge-ai:picture\/)/i // (bridge-ai:picture: meetings.js PIC_AT, a picture of the screen)
const PLAIN = /!\[((?:[^[\]\n`<\\]|\\[^[\]<\n])*)\]\((<[^[\]<>\n`\\]*>|[^\s[\]()<>`\\\x00-\x1f\x7f]*)((?:[ \t]+"[^[\]"\n`<>\\]*")?)\)/y
const TAG = /<(?:\/([a-z][a-z0-9-]*)\s*|([a-z][a-z0-9-]*)((?:\s+[a-z_:][\w:.-]*(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'<>=`]+))?)*)\s*\/?)>/iy
const ATTR = /([a-z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/gi
const WORDS = /^(?:alt|title|aria-label)$/
const LOADS = /^(?:style|script|iframe|object|embed|link|meta|base)(?![\w-])/i // (with what's inside it, or by being there)
// (An address in < > is a tag to a page's own HTML.)
const tagged = (to) => to[0] === '<' && (to.includes('=') || LOADS.test(to.slice(1)))
const bare = (to) => to.replace(/[\x00-\x20()<>"'`\\]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
// The start of what a browser could read as a tag, whatever its name goes on with (a.b, x_y, a=b); and a
// comment and an address on its own (<https://…>, <name@example.com>), a link and nothing more. What's kept
// has no picture named in it either: after a \ or a ` it isn't a tag, and what's in it is read as text.
const TAGLIKE = /<(?:\/?([a-z][a-z0-9-]*)|[!?])/iy
const COMMENT = /<!--(?:[^<>![-]|!(?!\\*\[)|\[|-(?!-))*-->/y
const AUTO = /<(?:(?:https?:\/\/|mailto:)[^\s<>"'()`[\]]*|[^\s<>:/\\@"'()`[\]]+@[^\s<>:/\\@"'()`[\]]+)>/iy

const ending = (x) => { let z = x.length; while (z && x[z - 1] === '\\') z--; return x.length - z } // (its last \s)
const at = (re, s, i) => { re.lastIndex = i; return re.exec(s) }
// (As a page reads one: whatever's in it that isn't seen is left out first.)
const near = (address) => { const a = String(address).replace(/[\x00-\x20]+/g, ''); return OURS.test(a) || !(FAR.test(a) || /[\\&]/.test(a)) }
// (An attribute can hold several: a srcset's.)
const allNear = (v) => near(v) && !v.includes('//') && v.split(/[\s,]+/).every(near)
const nameIn = (src) => { try { return decodeURIComponent(new URL(src, 'https://x.invalid/').pathname.split('/').pop()) } catch { return '' } }
const words = (said, src) => String(said || nameIn(src) || 'Picture').replace(/[[\]<>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200).replace(/[!\\\s]+$/, '') || 'Picture'

// A line or a name by itself.
export function unpictured(text) {
  const r = reader(String(text ?? ''))
  r.read()
  return r.out()
}
// What goes in a note's properties (its title, who was there), given all of them: they're shown as
// they're written, so a "<" is never written &lt;. One that could begin a tag has a space after it, but
// only where one of them has something ("=") a tag could be given to load.
export function unpicturedFront(all) {
  const kept = !all.some((x) => String(x).includes('='))
  return (text) => {
    const r = reader(String(text ?? ''), { less: (name) => (kept && name && !LOADS.test(name) ? '<' : '< '), front: true })
    r.read()
    return r.out()
  }
}

// Reads s in order, a piece at a time: read(from, to), a note's text, with nothing in it going on past
// its end; copy(x), as it is. less: what a "<" that isn't plainly a tag's is written as; front: it's a
// note's properties, where nothing is escaped.
function reader(s, { less = () => '&lt;', front = false } = {}) {
  // Whether brackets close on an address further on in the paragraph (looked for once for each), or any
  // is named elsewhere in the text ([name]: …).
  const named = /\]:[ \t]*\S/.test(s)
  let next = { index: -1 }
  const linked = (i) => { if (next && next.index < i) next = at(/\][([]|\n[ \t]*\n/g, s, i); return next?.[0][0] === ']' }
  let out = ''
  let last = '' // the last letter written but for any \ after it, and how many of those there are
  let slashes = 0
  const copy = (x) => {
    const n = ending(x)
    slashes = n + (n < x.length ? 0 : slashes)
    if (n < x.length) last = x[x.length - n - 1]
    out += x
  }
  // (What takes a picture's or a tag's place never joins what's before it into another one: "!" and a
  // link would be a picture again. A link's words are read a second time without the \ before their
  // brackets, so "!\[" is as good as "![" in one.)
  const link = (x) => { if (last === '!') copy(' '); copy(x) }
  // A "!" before a bracket that's to stay one (then: the bracket's own \, where it has none).
  const bang = (then = '') => copy(front ? '! ' : `${slashes % 2 ? '' : '\\'}!${then}`)
  const read = (from = 0, to = s.length) => {
    const t = s.slice(from, to)
    const more = /<|!\\*\[/g
    for (let i = 0; i < t.length;) {
      const n = at(more, t, i)
      const x = t.slice(i, n ? n.index : t.length)
      if (!n) { copy(x); return }
      i = n.index
      if (n[0] === '<') {
        // Not plainly a tag, an address or a comment: shown as it's written.
        const as = at(AUTO, t, i) || at(COMMENT, t, i)
        const tag = !as && at(TAG, t, i)
        const odd = !as && !tag && at(TAGLIKE, t, i)
        const now = as ? as[0] : tag ? tagWithout(tag, less) : odd ? less(odd[1]?.toLowerCase()) : '<'
        // (Escaped already, "\<": not twice.)
        const twice = now.startsWith('&lt;') && ending(x) % 2
        copy(twice ? x.slice(0, -1) : x)
        copy(now)
        i += (as || tag)?.[0].length || 1
        continue
      }
      copy(x)
      const m = n[0] === '![' && at(PLAIN, t, i)
      const src = m && m[2].replace(/^<|>$/g, '')
      if (m && near(src) && !tagged(m[2])) copy(m[0])
      // (In a link already, that one stays: its words alone.)
      else if (m) link(last === '[' && t.startsWith('](', i + m[0].length) ? words(m[1], src) : `[${words(m[1], src)}](${bare(src)}${m[3]})`)
      // By reference, or one in another's words: a link. Nothing it could be a picture of: as it reads.
      else if (n[0] === '![' && (named || linked(from + i))) link('')
      else bang(n[0] === '![' ? '\\' : '')
      i += m ? m[0].length : 1
    }
  }
  return { read, copy, out: () => out }
}
// A tag as it is when nothing in it loads anything; a picture's words, a link to it; and any other
// that would load something with nothing said in it but its name.
function tagWithout([all, close, tag, attrs], less) {
  const name = (close || tag).toLowerCase()
  if (LOADS.test(name)) return all.replace('<', () => less(name))
  if (!attrs) return all
  const has = [...attrs.matchAll(ATTR)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? ''])
  if (!/!\\*\[/.test(attrs) && has.every(([k, v]) => WORDS.test(k) || (name === 'a' && k === 'href') || (!/^(?:style$|on)/.test(k) && allNear(v)))) return all
  if (name !== 'img') return `<${name}${all.endsWith('/>') ? ' /' : ''}>`
  const val = (k) => has.find(([a]) => a === k)?.[1] || ''
  const src = (val('src') || val('srcset')).trim().split(/\s/)[0]
  const said = words(val('alt') || val('title'), src)
  return /^(?:https?:)?\/\/[^()<>"'`\\]+$/i.test(src) ? ` [${said}](${src.replace(/^\/\//, 'https://')})` : ` ${said}`
}

// The folder beside a note its pictures are in, as their addresses there (in < >) name it.
export const folderIn = (name) => `${LOADS.test(name) ? './' : ''}${name.replace(/[%&=[\]]/g, encodeURIComponent)}`

// ---------- A whole note ----------
// Your own words in one stay as they are: keep(yours) where the note is put together, a line or more of
// it, and unpicturedNote(note, keep) once it is.
export function keeper() {
  const id = globalThis.crypto.randomUUID()
  const keep = (x) => `${id}<\n${x}\n>${id}`
  keep.parts = (text) => text.split(new RegExp(`${id}<\n|\n>${id}`)) // (every other one is yours)
  return keep
}
// Code stays as it's written too, with any address in it: nobody's asked for a picture that's only shown
// as code. But one program's code can be another's text, and that one would load it, so only what every
// reader of Markdown takes for code is: a fence at the start of its line, closed by the very next one, the
// same; and `words` on one line, in a paragraph where each ` has its pair and nothing else could take one
// of them for its own (an address, a tag, a link's title). Past anything that could be read two ways (a
// fence left open or in a list, HTML that holds what's after it, a notes app's own comments and formulas)
// none is: it's read as text, which only ever takes pictures out.
const FENCE = /`{3}|~{3}/
const OPENS = /^(`{3,}|~{3,}) ?[\w+#.-]*$/
const BLANK = /^[ \t]*$/
const ODD = /[\x00-\x08\x0b-\x1f\x7f\x85\u2028\u2029]/
const INLINE = /^(?:a|abbr|b|bdi|bdo|br|cite|del|em|i|img|ins|kbd|mark|q|s|small|span|strong|sub|sup|u|var|wbr)$/i
// A fence whose words are drawn rather than shown (a diagram, a notes app's query) can ask for a picture
// itself: one that's none of these is marked as text. A diagram with no address in it stays one.
const LABEL = /^([ \t>*+\-\d.)]*(?:`{3,}|~{3,}))[ \t]*([^`~\s][^`]*)$/
const SHOWN = /^(?:te?xt|plain|plaintext|md|markdown|html?|xml|css|s[ac]ss|less|[cm]?jsx?|javascript|tsx?|typescript|json[5cl]?|ya?ml|toml|ini|env|csv|sh|bash|zsh|fish|shell|console|shell-session|powershell|ps1|bat|py|python|rb|ruby|go|golang|rs|rust|java|kt|kotlin|swift|objc|objective-c|c|h|cc|cpp|c\+\+|cs|csharp|c#|php|perl|r|lua|dart|scala|elixir|erlang|haskell|clojure|sql|graphql|gql|proto|protobuf|diff|patch|log|http|nginx|docker|dockerfile|make|makefile|cmake|hcl|terraform|tf|vue|svelte|vb|asm|groovy|gradle)$/i
const ADDRESS = /https?:|\/\/|&[#\w]+;|#\w+;|\\[xu/\d]/i

export function unpicturedNote(text, keep = null) {
  const whole = String(text ?? '').replace(/\r\n?/g, '\n')
  const lines = []
  const yours = []
  for (const [k, part] of (keep ? keep.parts(whole) : [whole]).entries()) {
    for (const [n, x] of part.split('\n').entries()) {
      if (n || !k) { lines.push(x); yours.push(k % 2 === 1) } else { lines[lines.length - 1] += x; yours[yours.length - 1] ||= k % 2 === 1 }
    }
  }
  const s = lines.join('\n')
  if (!/!\\*\[|<|`{3}|~{3}/.test(s)) return s
  const starts = []
  lines.reduce((n, x) => { starts.push(n); return n + x.length + 1 }, 0)
  const ends = (i) => starts[i] + lines[i].length
  const asIs = [] // [from, to, what's written there instead], in order
  let odd = /\$\$|%%|\{[%{]/.test(s) || /^\s*(?:---|\+\+\+)/.test(s)
  let last = lines.length // (the last line with an address in it)
  while (last-- && !ADDRESS.test(lines[last]));
  let on = '' // what the paragraph a line would go on from has in it, outside its code
  for (let i = 0; i < lines.length;) {
    if (BLANK.test(lines[i])) { on = ''; i++; continue }
    let z = i + 1
    if (FENCE.test(lines[i])) {
      const run = OPENS.exec(lines[i])?.[1]
      // (Straight after a paragraph only where nothing there could take it in: a tag, a table, a link's
      // own line, [name]:.)
      const could = run && !odd && (!on || (run[0] === '`' && !/<[a-z/!?]|\||\]:/i.test(on)))
      while (could && z < lines.length && !FENCE.test(lines[z])) z++
      const closed = could && lines[z] === run && !ODD.test(s.slice(starts[i], starts[z]))
      const [, before, label] = (!yours[i] && LABEL.exec(lines[i])) || []
      const drawn = label && !SHOWN.test(label.trim().split(/[\s,:]/)[0]) && !(/^mermaid\s*$/i.test(label) && (closed ? !lines.slice(i, z).some((x) => ADDRESS.test(x)) : i > last))
      if (drawn) asIs.push([starts[i], ends(i), unpictured(`${before}text ${label}`)])
      else if (closed || yours[i]) asIs.push([starts[i], ends(i)])
      if (closed) asIs.push([ends(i), ends(z)])
      else odd = true
      on = ''
      i = closed ? z + 1 : i + 1
      continue
    }
    while (z < lines.length && !BLANK.test(lines[z]) && !FENCE.test(lines[z]) && yours[z] === yours[i]) z++
    const { spans, bare } = yours[i] || odd ? { spans: [], bare: lines.slice(i, z).join('\n') } : spansIn(lines.slice(i, z))
    if (yours[i]) asIs.push([starts[i], ends(z - 1)])
    for (const [n, a, b] of spans) asIs.push([starts[i + n] + a, starts[i + n] + b])
    on = bare
    odd ||= (yours[i] ? opened : holds)(bare)
    i = z
  }
  const r = reader(s)
  let from = 0
  for (const [a, b, instead] of asIs) { r.read(from, a); r.copy(instead ?? s.slice(a, b)); from = b }
  r.read(from)
  return r.out()
}
// Whether a tag or a comment at the start of a line could hold what's after it (one inside a line can't);
// and, in your own words, whether any could, or one is left open.
const holds = (x) => [...x.matchAll(/^[ \t>*+\-\d.)]*(<(?:\/?([a-z][\w.:-]*)|[!?]))/gim)].some((m) => !INLINE.test(m[2] || '') && !at(AUTO, x, m.index + m[0].length - m[1].length))
const opened = (x) => [...x.matchAll(/<(?:\/?([a-z][\w.:-]*)|[!?])/gi)].some((m) => !(at(AUTO, x, m.index) || (INLINE.test(m[1] || '') && at(TAG, x, m.index))))
// The `words` in a paragraph's lines that are code to anyone: { spans: [[line, from, to]], bare: the rest
// of it }, or none of them when one ` could be anything else's.
function spansIn(lines) {
  const all = lines.join('\n')
  const none = { spans: [], bare: all }
  if (!all.includes('`') || ODD.test(all)) return none
  const spans = []
  const rest = []
  for (const [n, x] of lines.entries()) {
    const runs = [...x.matchAll(/`+/g)]
    if (runs.length % 2) return none
    let bare = ''
    let from = 0
    for (let k = 0; k < runs.length; k += 2) {
      const [a, b] = [runs[k], runs[k + 1]]
      const before = x.slice(from, a.index)
      const code = x.slice(a.index + a[0].length, b.index)
      // (Not joined to an address, which would take it in; not across a table's cells; and not a notes
      // app's `= query`.)
      if (a[0] !== b[0] || /[:.@]/.test(before.slice(Math.max(before.lastIndexOf(' '), before.lastIndexOf('\t')) + 1)) || /\||\\$|^\s*\$?=/.test(code)) return none
      from = b.index + b[0].length
      spans.push([n, a.index, from])
      bare += `${before}\0`
    }
    rest.push(bare + x.slice(from))
  }
  const bare = rest.join('\n')
  // (What's left: no tag, escape or formula, and no bracket but a task's and a plain link's.)
  const plain = bare.replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[[ xX]\](?=[ \t])/gm, '').replace(/\[[^[\]\n]*\]\([^()\s"'<>\0]*\)/g, '')
  return /<[a-z/!?]|[\\${}[\]]|%%/i.test(plain) ? none : { spans, bare }
}
