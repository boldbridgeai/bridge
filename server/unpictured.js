// Words a model or a meeting wrote, for a note that's saved (meetings.js noteParts): in a notes app, in
// Files or in Studio a note shows the pictures it names, and one from the web would tell its server the
// note was opened, with whatever its address carries. So the only pictures left are those written plainly
// and kept beside the note (or all in the text, data:); every other way of asking for one is taken apart,
// whichever program reads the note: its words stay, a link to it where it's on the web.
const FAR = /^(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i
const OURS = /^(?:data:image\/|bridge-ai:picture\/)/i // (bridge-ai:picture: meetings.js PIC_AT, a picture of the screen)
const PLAIN = /!\[((?:[^[\]\n`<\\]|\\[^[\]\n])*)\]\((<[^<>\n`\\]*>|[^\s()<>`\\\x00-\x1f\x7f]*)((?:[ \t]+"[^"\n`<>\\]*")?)\)/y
const TAG = /<(\/?)([a-z][a-z0-9-]*)((?:\s+[a-z_:][\w:.-]*(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'<>=`]+))?)*)\s*\/?>/iy
const ATTR = /([a-z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/gi
const WORDS = /^(?:alt|title|aria-label)$/
const LOADS = /^(?:style|script|iframe|object|embed|link|meta|base)$/ // (with what's inside it, or by being there)
// The start of what a browser could read as a tag, and a comment with nothing in it that could be one.
const TAGLIKE = /<(?:\/?[a-z][a-z0-9-]*(?:[\s/>"']|:[^<>]*["'(])|[!?])/iy
const COMMENT = /<!--(?:[^<>-]|-(?!-))*-->/y
// An address on its own (<https://…>, <name@example.com>), a link and nothing more.
const AUTO = /<(?:(?:https?:\/\/|mailto:)[^\s<>"'()`]*|[^\s<>:/\\@"'()`]+@[^\s<>:/\\@"'()`]+)>/iy

const at = (re, s, i) => { re.lastIndex = i; return re.exec(s) }
// (As a page reads one: whatever's in it that isn't seen is left out first.)
const near = (address) => { const a = String(address).replace(/[\x00-\x20]+/g, ''); return OURS.test(a) || !(FAR.test(a) || /[\\&]/.test(a)) }
const nameIn = (src) => { try { return decodeURIComponent(new URL(src, 'https://x.invalid/').pathname.split('/').pop()) } catch { return '' } }
const words = (said, src) => String(said || nameIn(src) || 'Picture').replace(/[[\]<>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200).replace(/[!\\\s]+$/, '') || 'Picture'

export function unpictured(text) {
  const s = String(text ?? '')
  if (!/!\[|</.test(s)) return s
  // Whether brackets close on an address further on in the paragraph (looked for once for each), or any
  // is named elsewhere in the text ([name]: …).
  const named = /\]:[ \t]*\S/.test(s)
  let next = { index: -1 }
  const linked = (i) => { if (next && next.index < i) next = at(/\][([]|\n[ \t]*\n/g, s, i); return next?.[0][0] === ']' }
  let out = ''
  // (What takes a picture's or a tag's place never joins what's before it into another one: "!" and a
  // link would be a picture again.)
  const link = (x) => { out += out.endsWith('!') ? ` ${x}` : x }
  for (let i = 0; i < s.length;) {
    if (s[i] === '!' && s[i + 1] === '[') {
      const m = at(PLAIN, s, i)
      const to = m && m[2].replace(/^<|>$/g, '')
      if (m && near(to)) out += m[0]
      // (In a link already, that one stays: its words alone.)
      else if (m) link(out.endsWith('[') && s.startsWith('](', i + m[0].length) ? words(m[1], to) : `[${words(m[1], to)}](${m[2]}${m[3]})`)
      // By reference, or one in another's words: a link. Nothing it could be a picture of: as it reads.
      else if (named || linked(i)) link('')
      else out += '!\\'
      i += m ? m[0].length : 1
      continue
    }
    const as = s[i] === '<' && (at(AUTO, s, i) || at(COMMENT, s, i))
    const tag = s[i] === '<' && !as && at(TAG, s, i)
    if (as || tag) { out += as ? as[0] : tagWithout(tag); i += (as || tag)[0].length; continue }
    // Not plainly a tag, an address or a comment: shown as it's written.
    out += s[i] === '<' && at(TAGLIKE, s, i) ? '&lt;' : s[i]
    i++
  }
  return out
}
// A tag as it is when nothing in it loads anything; a picture's words, a link to it; and any other
// that would load something with nothing said in it but its name.
function tagWithout([all, close, tag, attrs]) {
  const name = tag.toLowerCase()
  if (LOADS.test(name)) return all.replace('<', '&lt;')
  if (close || !attrs) return all
  const has = [...attrs.matchAll(ATTR)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? ''])
  if (has.every(([k, v]) => WORDS.test(k) || (name === 'a' && k === 'href') || (!/^(?:style$|on)/.test(k) && near(v) && !v.includes('//')))) return all
  if (name !== 'img') return `<${name}${all.endsWith('/>') ? ' /' : ''}>`
  const val = (k) => has.find(([a]) => a === k)?.[1] || ''
  const src = (val('src') || val('srcset')).trim().split(/\s/)[0]
  const said = words(val('alt') || val('title'), src)
  return /^(?:https?:)?\/\/[^()<>"'`\\]+$/i.test(src) ? ` [${said}](${src.replace(/^\/\//, 'https://')})` : ` ${said}`
}
