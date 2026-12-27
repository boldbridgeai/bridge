// Words a model or a meeting wrote, for wherever they leave the page to: a note that's saved, a file that's
// exported, what an agent is given, what's copied. A notes app, Files or Studio shows the pictures a note
// names, and one from the web would tell its server the note was opened, with whatever its address
// carries. So the only pictures left are those kept beside the note (or all in the text, data:).
//
// Nothing anybody wrote is dropped, and nothing has to be told apart by where it is (code, a list, a page's
// own HTML), since programs that read Markdown don't agree on that. What could load something gets a space
// where no program reads a picture or a tag any more, "! [" and "< ", wherever it stands. Two things
// are nicer than that, and neither is needed for it to hold: a picture written plainly in a paragraph
// is a link with its words, and a block of code nobody could take for anything else stays as it is.

const FAR = /^(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i
const OURS = /^(?:data:image\/|bridge-ai:picture\/)\S*$/i // (bridge-ai:picture: meetings.js PIC_AT, a picture of the screen)
const at = (re, s, i) => { re.lastIndex = i; return re.exec(s) }
// A picture in full, ![words](address "title"), and a notes app's own, ![[name]]: groups 1 to 3 are its
// words, its address and its title.
const PLAIN = /!\[((?:[^[\]\n`<\\]|\\[^[\]<\n])*)\]\((<[^[\]<>\n`\\]*>|(?:[^\s[\]()<>`\\\x00-\x1f\x7f]|\([^\s[\]()<>`\\\x00-\x1f\x7f]*\))*)((?:[ \t]+(?:"[^[\]"\n`<>\\]*"|'[^[\]'\n`<>\\]*'))?)\)/y
const EMBED = /!()\[\[([^[\]\n<>`\\]+)\]\](?![[(])/y
// (As a page reads an address: whatever's in it that isn't seen is left out first. One written in codes,
// &#58; for ":", isn't told from one on the web.)
const near = (address) => { const a = String(address).replace(/[\x00-\x20]+/g, ''); return OURS.test(a) || !(FAR.test(a) || /\\|&(?:#|\w+;)/.test(a)) }

// What may follow a "<" and stay: a whole tag every browser reads the same (names 1 and 2: closing, opening;
// 3: what's in it), an address on its own (<https://…>, <name@example.com>: a link and nothing more), and
// a type's name in code or words with nothing in them a program could make anything of (Map<K, V>). One
// may write out a page's own HTML with Markdown in it, so a tag holds nothing that could cut it in two.
// (To that HTML an address is a tag too, and what follows a slash can be said in it: <x:/style=…>. So it's
// only one every reader takes for an address, with nothing of the kind.)
const TAG = /<(?:\/([a-z][a-z0-9-]*)\s*|([a-z][a-z0-9-]*)((?:\s+[a-z_:][\w:.-]*(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'<>=`]+))?)*)\s*\/?)>/iy
const AUTO = /<(?:[a-z][a-z0-9+.-]{1,31}:(?:(?!\/[a-z_:][\w:.-]*=)[^\s<>"'`[\]\\|\x00-\x1f])*|[\w.+-]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)>/iy
const WORDS = /<(?!base\b)[a-z](?:[a-z0-9 \t,.|?<-]|::){0,120}>/iy
// (Whole, with nothing said in it, and what's after it is read as it was.)
const LIGHT = /<\/?(?:br?|em|i|mark|s|small|strong|sub|sup|u)\s*\/?>/iy
const CUT = /[\n\\`*~|[\]]|_(?![a-z0-9])/i
const ATTR = /([a-z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/gi
// Not these, though: what follows one is read as styles, a program or a drawing; and with anything said in
// it, one of the others loads something by being there.
const INSIDE = /<(?:style|script|svg)(?![\w-])/iy
const NEVER = /^(?:iframe|object|embed|link|meta|base|frame)$/i
const attrsOf = (x) => [...(x || '').matchAll(ATTR)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? ''])
// Whether something said in a tag loads nothing: words, where a link goes, a style with no address in it,
// or addresses beside the note (a srcset has several). (class="mermaid": what's in it is drawn.)
const asksNobody = (tag, [k, v]) => {
  if (/^(?:alt|title|aria-label)$/.test(k) || (/^a$/i.test(tag) && k === 'href')) return true
  if (k === 'style') return /^[\w\s:;#%.,!-]*$/.test(v)
  return !/^on/.test(k) && !/mermaid/i.test(v) && (k === 'src' ? near(v) : OURS.test(v) || (!v.includes('(') && v.split(/[\s,]+/).every(near)))
}
// Whether what a browser could take for a tag at i ends as one, and whether it loads nothing, wherever it is.
const whole = (s, i) => at(AUTO, s, i) || at(WORDS, s, i) || at(TAG, s, i)
function harmless(s, i) {
  if (!/[a-z]/i.test(s[i + 1] || '')) return true
  if (at(INSIDE, s, i)) return false
  if (at(AUTO, s, i) || at(WORDS, s, i)) return true
  const tag = at(TAG, s, i)
  return !!tag && !(NEVER.test(tag[2]) && tag[3].trim()) && !CUT.test(tag[0]) && attrsOf(tag[3]).every((a) => asksNobody(tag[2], a))
}
// An <img> that says nothing but which picture, as a link with its words.
function pictureLink([, , tag, attrs]) {
  const has = attrsOf(attrs)
  if (tag?.toLowerCase() !== 'img' || !has.every(([k]) => /^(?:src|srcset|alt|title|width|height|align|border|loading|decoding)$/.test(k))) return null
  const val = (k) => (has.find(([a]) => a === k)?.[1] || '').replace(/\s+/g, ' ').trim()
  const src = val('src') || val('srcset').split(/[\s,]/)[0]
  const said = val('alt') || val('title')
  return /^(?:https?:)?\/\/[^\s()<>"'`\\[\]]+$/i.test(src) && !/[[\]<>`\\]/.test(said) ? `[${said || nameIn(src)}](${src.replace(/^\/\//, 'https://')})` : null
}
// (An address in < >, ![words](<My shots/a.png>), is a tag to a page's own HTML: it's only a name when it
// isn't one of those.)
const NAMED = /^(?:style|script|svg|iframe|object|embed|link|meta|base|frame)(?![\w-])/i
const nameIn = (src) => { let n = ''; try { n = decodeURIComponent(new URL(src, 'https://x.invalid/').pathname.split('/').pop()) } catch { /* no name in it */ } return n.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Picture' }

// Reads s in order, a piece at a time: read(from, to), and copy(x), as it is. code: these words could be
// code to somebody, so nothing but a space is put in. refs: whether a name isn't to be given an address
// ([name]: …), for your own words have a picture that goes by it. bare: no tag with anything said in it
// stays, for yours have one that's never ended ("a <b"), which would take that in.
function reader(s, { refs = null, bare = false } = {}) {
  let out = ''
  const copy = (x) => { out += x }
  const read = (from = 0, to = s.length, code = false) => {
    const t = s.slice(from, to)
    const more = refs ? /<|!\\*\[|\]:/g : /<|!\\*\[/g
    let last = '' // the letter before
    for (let i = 0; ;) {
      const n = at(more, t, i)
      const x = t.slice(i, n ? n.index : t.length)
      copy(x)
      if (!n) return
      last = x[x.length - 1] || last
      i = n.index
      let now = n[0][0]
      let long = 1
      if (now === ']') now = refs(t.slice(Math.max(0, i - 1000), i)) ? '] ' : ']'
      else if (now === '<') {
        if (bare ? /[a-z/!?]/i.test(t[i + 1] || '') && !at(LIGHT, t, i) : !harmless(t, i)) {
          const tag = !code && at(TAG, t, i)
          const link = tag && pictureLink(tag)
          now = !link ? '< ' : /^$|\s/.test(last) ? link : ` ${link}`
          if (link) long = tag[0].length
        }
      } else {
        const m = n[0] === '![' && (at(EMBED, t, i) || at(PLAIN, t, i))
        const [, said, src, title] = m || []
        if (m && near(src.replace(/^<|>$/g, '')) && (src[0] !== '<' || !(src.includes('=') || NAMED.test(src.slice(1))))) { now = m[0]; long = m[0].length }
        // (After a letter, the "!" is what was said.)
        else if (m && title != null && src[0] !== '<' && !code && /^$|[\s([|>*_]/.test(last)) {
          now = `[${said.trim() ? said : nameIn(src)}](${src}${title})`
          long = m[0].length
        } else now = '! '
      }
      copy(now)
      last = now[now.length - 1]
      i += long
    }
  }
  return { read, copy, out: () => out }
}

// A line or a name by itself.
export function unpictured(text) {
  const s = String(text ?? '')
  const r = reader(s)
  r.read(0, s.length, s.includes('`'))
  return r.out()
}
// One in a note's properties, which a program may read otherwise than Markdown: no tag at all, when there's
// a "=" for something to be said in one.
export const unpicturedValue = (text) => unpictured(String(text ?? '').replace(/<(?=[a-z/!?])/gi, (m, i, all) => (all.includes('=') ? '< ' : m)))
// The folder beside a note its pictures are in, as their addresses there (in < >) name it.
export const folderIn = (name) => `${NAMED.test(name) ? './' : ''}${name.replace(/[%&=#`[\]]/g, encodeURIComponent)}`

// ---------- A whole note ----------
// Your own words in one stay as they are: keep(yours) where the note is put together, a line or more of
// it, and unpicturedNote(note, keep) once it is. (A block of code you never ended ends with your words, so
// what comes after isn't in it.)
export function keeper() {
  const id = globalThis.crypto.randomUUID()
  const keep = (x) => `${id}<\n${x}\n>${id}`
  keep.parts = (text) => text.split(new RegExp(`${id}<\n|\n>${id}`)) // (every other one is yours)
  return keep
}
const leftOpen = (mine) => {
  let run = ''
  for (const x of mine.split('\n')) {
    const [, set = '', mark, more = ''] = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(x) || []
    if (mark && run) { if (mark.startsWith(run.trim()) && !more.trim()) run = '' } else if (mark && !(mark[0] === '`' && more.includes('`'))) run = set + mark
  }
  return /^[`~]/.test(run) && !opened(mine) ? `\n${run}` : ''
}
export function unpicturedNote(text, keep = null) {
  const all = String(text ?? '').replace(/\r\n?/g, '\n')
  const lines = []
  const yours = []
  for (const [k, part] of (keep ? keep.parts(all) : [all]).entries()) {
    for (const [n, x] of `${part}${k % 2 ? leftOpen(part) : ''}`.split('\n').entries()) {
      if (n || !k) { lines.push(x); yours.push(k % 2 === 1) } else { lines[lines.length - 1] += x; yours[yours.length - 1] ||= k % 2 === 1 }
    }
  }
  const s = lines.join('\n')
  if (!/!\\*\[|<|`{3}|~{3}/.test(s)) return s
  const starts = startsOf(lines)
  // (A picture of yours that goes by name is ![name] or ![words][name]: only you say where it is. Any of
  // your words between brackets could be a name, all of them once a bracket's left open.)
  const mine = lines.filter((x, i) => yours[i]).join('\n')
  const named = mine.replace(/!\[[^[\]]*\]\([^()\n]*\)|!\[\[/g, '')
  const fold = (x) => x.toLowerCase().toUpperCase().replace(/[^\p{L}\p{N}^]/gu, '')
  const names = new Set(named.split(/[[\]]/).map(fold))
  const every = /!\[[^[\]\n]*$/m.test(named)
  const r = reader(s, {
    refs: named.includes('![') && ((before) => { const from = Math.max(before.lastIndexOf('['), before.lastIndexOf(']')); return every || from < 0 || names.has(fold(before.slice(from + 1))) }),
    bare: [...mine.matchAll(/<[a-z]/gi)].some((m) => !whole(mine, m.index)),
  })
  for (const { i, z, kind, odd } of blocks(lines, yours)) {
    const [from, to] = [starts[i], starts[z]]
    if (yours[i] || kind === 'blank') { r.copy(s.slice(from, to)); continue }
    if (kind === 'words') { r.read(from, to, odd || s.slice(from, to).includes('`')); continue }
    // A fence: the line that begins it, and (when it's surely one) what's in it as it is.
    const first = starts[i + 1]
    const drawn = drawnAt(lines, i)
    if (drawn) {
      r.read(from, from + drawn, true)
      r.copy('text ')
    }
    r.read(from + drawn, first, true)
    r.copy(s.slice(first, to))
  }
  return r.out()
}
// A text with all of it but its code put through fn, a stretch at a time (studio.js: a deck's).
export function butCode(text, fn) {
  const lines = text.split('\n')
  const starts = startsOf(lines)
  let out = ''
  let from = 0
  for (const { i, z, kind } of blocks(lines)) {
    if (kind !== 'code') continue
    out += fn(text.slice(from, starts[i])) + text.slice(starts[i], starts[z])
    from = starts[z]
  }
  return out + fn(text.slice(from))
}
const startsOf = (lines) => { const all = [0]; for (const x of lines) all.push(all[all.length - 1] + x.length + 1); all[lines.length]--; return all }

// A text's lines in stretches, i to z: 'blank', 'words' (a paragraph), 'mark' (a line with a fence's mark
// in it) and 'code': a fence at the start of its line, closed, that every reader takes for one. Past
// anything one could read otherwise (odd) none is taken for one: a fence left open or set in, HTML that
// could hold what's after it, a notes app's own comments, formulas and templates.
const FENCE = /`{3}|~{3}/
const OPENS = /^(?:(`{3,})[^`]*|(~{3,})[^~`]*)$/
const BLANK = /^[ \t]*$/
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f\x85\u2028\u2029]/
const INLINE = /^(?:a|abbr|b|bdi|bdo|br|cite|del|em|i|img|ins|kbd|mark|q|s|small|span|strong|sub|sup|u|var|wbr)$/i
function* blocks(lines, yours = []) {
  let odd = /^(?:---|\+\+\+)/.test(lines.find((x) => !BLANK.test(x)) || '')
  let on = '' // the paragraph a line would go on from
  for (let i = 0, z; i < lines.length; i = z) {
    z = i + 1
    if (BLANK.test(lines[i])) { on = ''; yield { i, z, kind: 'blank' }; continue }
    if (FENCE.test(lines[i])) {
      const run = !odd && OPENS.exec(lines[i])?.slice(1).find(Boolean)
      // (Straight after a paragraph only where nothing there could take it in: a tag, a table, a link's
      // own line, [name]:.)
      if (run && (!on || (run[0] === '`' && !/<[a-z/!?]|\||\]:/i.test(on)))) {
        while (z < lines.length && !lines[z].trimStart().startsWith(run)) z++
        const code = lines.slice(i, z)
        if (lines[z]?.replace(/ +$/, '') === run && !code.some((x, n) => CONTROL.test(x) || !yours[i + n] !== !yours[z])) { z++; on = ''; yield { i, z, kind: 'code' }; continue }
        z = i + 1
      }
      odd = true
      on = ''
      yield { i, z, kind: 'mark' }
      continue
    }
    while (z < lines.length && !BLANK.test(lines[z]) && !FENCE.test(lines[z]) && !yours[z] === !yours[i]) z++
    on = lines.slice(i, z).join('\n')
    yield { i, z, kind: 'words', odd }
    odd ||= /\$\$|%%|\{[%{]/.test(on) || (yours[i] ? opened : holds)(on)
  }
}
// Whether a tag or a comment at the start of a line could hold what's after it (one inside a line can't);
// and, in your own words, whether any could, or one is left open.
const holds = (x) => [...x.matchAll(/^[ \t>*+\-\d.)]*(<(?:\/?([a-z][\w.:-]*)|[!?]))/gim)].some((m) => !INLINE.test(m[2] || '') && !at(AUTO, x, m.index + m[0].length - m[1].length))
const opened = (x) => [...x.matchAll(/<(?:\/?([a-z][\w.:-]*)|[!?])/gi)].some((m) => !(at(AUTO, x, m.index) || (INLINE.test(m[1] || '') && at(TAG, x, m.index))))

// Where in its line a fence's label is, when what's in it could be drawn by a notes app rather than shown
// (a diagram, a query), which can ask for a picture itself; 0 when it's fine. Shown: the languages here,
// and a Mermaid diagram that ends where it surely does and can't load anything.
const SHOWN = new Set(`text txt plain plaintext output console shell shellsession shell-session sh bash zsh fish powershell pwsh ps1 bat cmd batch
  md markdown mdx rst asciidoc html htm xhtml xml xsl css scss sass less stylus js mjs cjs jsx javascript ts mts cts tsx typescript vue svelte astro angular
  json json5 jsonc jsonl yaml yml toml ini env dotenv properties conf config csv tsv editorconfig gitignore diff patch log http https regex
  py python py3 python3 ipython rb ruby erb go golang rs rust java kt kotlin swift objc objective-c objectivec c h cc cpp cxx hpp c++ cs csharp c# fs fsharp f# vb vbnet vba
  php perl pl r rmd lua luau dart scala sbt groovy gradle elixir ex exs heex erlang erl haskell hs ocaml ml reason elm purescript clojure clj cljs lisp elisp scheme racket julia jl nim
  zig crystal d v odin gleam solidity sol vyper move cairo wasm wat asm assembly nasm mips arm llvm cuda glsl hlsl wgsl metal verilog systemverilog vhdl ada pascal delphi fortran cobol
  matlab octave mathematica wolfram stata sas spss latex tex bibtex typst apex abap sql mysql postgres postgresql pgsql plsql tsql sqlite graphql gql cypher sparql prisma dbml kql promql
  proto protobuf thrift avro nginx apache caddy docker dockerfile compose make makefile cmake bazel starlark nix hcl terraform tf bicep puppet jenkinsfile helm rego cue jsonnet
  handlebars hbs mustache jinja jinja2 j2 liquid twig ejs pug haml blade razor applescript autohotkey ahk awk sed jq vim viml tcl prolog coq lean agda gherkin cucumber robot
  smalltalk qml gdscript actionscript coffee coffeescript`.split(/\s+/))
function drawnAt(lines, i) {
  const m = /^(.*?)(?<![`~])(`{3,}(?=[^`]*$)|~{3,})[ \t]*(?=[^\s`~])/.exec(lines[i])
  if (!m || /\p{L}/u.test(m[1].replace(/\[\^[^\]]{0,200}\]:/g, ''))) return 0
  const label = lines[i].slice(m[0].length)
  if (SHOWN.has(label.split(/[\s,:;{([]/)[0].toLowerCase())) return 0
  if (!/^mermaid\s*$/i.test(label)) return m[0].length
  let z = i + 1
  while (z < lines.length && !lines[z].includes(m[2])) z++
  const ends = lines[z]?.replace(/ +$/, '') === m[1].replace(/[^\s>]/g, ' ') + m[2]
  // (Each line as it is there: not set in, nor in a quote.)
  return ends && loadsNothing(lines.slice(i + 1, z).map((x) => x.replace(/^[ \t>]+/, '')).join('\n')) ? 0 : m[0].length
}
// Whether a diagram loads nothing once it's drawn. An address can be spelt so that nobody sees it's one, so
// what counts is that nothing's there to load it: Mermaid 11 has a picture only from a tag in a label, a
// node's or a person's own (@{ img: … }, properties), a style or settings. An address somewhere else, in
// words or in a click, is only words or a link.
function loadsNothing(written) {
  // (As it's written, and as Mermaid reads it, without its lines of %%.)
  const read = written.replace(/^[^\S\n]*%%(?!\{)[^\n]+\n?/gm, '')
  const kind = /^\s*(\w*)/.exec(read)[1]
  // (And as it's read once more: before it reads a diagram, Mermaid takes the last ; off a line of styles,
  // which it knows by "style" or "classDef" anywhere in it. What that ; kept apart could be a picture's.)
  const off = (x) => { const i = x.lastIndexOf(';'); return i < 0 ? x : x.slice(0, i) + x.slice(i + 1) }
  const without = (...words) => read.split('\n').map((x) => words.reduce((y, w) => (w.test(y) ? off(y) : y), x)).join('\n')
  return [written, read, without(/style|classDef/), without(/style/, /classDef/)].every((x) => drawsAlone(x, kind))
}
const WORDY = /^(?:mindmap|timeline|kanban|journey|gantt|treeView|sequenceDiagram)$/i
const LOOSE = /^(?:state|er|requirement|block|treemap)/i
function drawsAlone(code, kind) {
  // Every "<" is a new line (<br>), a type's name (<<interface>>), an arrow, a relation or a "less than".
  if (/<(?!br ?\/?>|<?-|[|=.[ \d])/i.test(code.replace(/<<(?!br|style|script)[\w-]+>>/gi, 'x'))) return false
  // No settings, no node made of a picture, no formula, no letter written another way, Mermaid's own (ﬂ°, ¶ß)
  // among them, and no style that names an address, however it's put together.
  if (/@\{|%%[ \t]*\{|^[ \t]*---|!\[|\$\$|[\\ﬂ¶\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029\ufeff]|&(?:#|\w+;|[lg]t|amp|quot)|(?:url|src|image(?:-set)?)\(|@import|!important/im.test(code)) return false
  // A line of styles is letters, digits and little else, all of it on that line. (WORDY: kinds with none,
  // where it's words. LOOSE: kinds where one may follow something else after a space.) Mermaid takes the
  // last ; off one itself: any other could end a letter's code.
  if (!WORDY.test(kind)) {
    for (const [, x] of code.matchAll(LOOSE.test(kind) ? /(?:^|[;{}\s])((?:style|classDef|linkStyle)(?:[^\S\n].*|$))/gim : /(?:^|[;{}])[^\S\n]*((?:style|classDef|linkStyle)(?:[^\S\n].*|$))/gim)) {
      if (!/^[\p{L}\p{N}_ \t:#,.%;-]+$/u.test(x) || !/^\w+[ \t]+[^ \t:]+[ \t]+[^ \t:][^:]*:/.test(x)) return false
    }
  }
  if (/#(?!quot;)\w+;/.test(code.replace(/^([ \t]*(?:style|classDef|linkStyle)[ \t].*);[ \t]*$/gim, '$1'))) return false
  // A type between ~ is put between < and >, a C4 colour is any words in quotes, and a person in a sequence
  // can be given a picture.
  const type = code.search(/~[a-z/!?]/i)
  if (type >= 0 && code.includes('=', type)) return false
  if (/Color[^\S\n]*=[^\S\n]*"[^"]*\(|Update(?:Element|Rel)Style\s*\([^()]*\(/i.test(code)) return false
  return !(/sequenceDiagram/i.test(code) && /(?:^|[;}]|\bend|sequenceDiagram)[^\S\n]*(?:properties|details)\b/im.test(code))
}
