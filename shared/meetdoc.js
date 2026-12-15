// A meeting as a document, the way its Word file and PDF are made of it: the nodes Studio's editor
// keeps (Tiptap's JSON), read from Markdown with no page needed, so the server (a zip of meetings,
// server/meetsmart.js) and the page (Save as Word or PDF, src/components/meetings/exporting.js)
// make the same file. shared/meetdocx.js writes it as Word, src/components/studio/docpdf.js as a PDF.
//
//   heading       { level }: 0 is the document's title (Word's Title style), 1 to 3 its headings
//                 (Heading 1 to 3, which Word's navigation pane lists); anchor: a place a contents
//                 list links to; newPage: on a page of its own.
//   paragraph     { facts }: the line of when, how long and who under a title, set quieter; lead:
//                 what it was for, under the title; keep: its lines on one page (a turn of the transcript).
//   bulletList, orderedList ({ start }), taskList (taskItem { checked }), blockquote, codeBlock,
//   horizontalRule, table (tableRow, tableHeader, tableCell: the first row is the header row).
//   image         { ref, caption, alt, wide }: ref is the picture's file in the meeting's folder
//                 ("captures/…"), which the page or the server reads and puts in as src (a data: URL)
//                 or data (its bytes), with width and height; caption: runs under it.
//   text runs     marks bold, italic, strike, code, link ({ href }: a web or mail address, or
//                 #anchor for a place in the document), muted (a time, in grey).
// No Markdown is left in the words: a ** or __ the Markdown didn't close, a # or > starting a line,
// HTML (a <br> is a line break) and entities (&amp;) are taken out or read as what they stand for.
import { marked } from 'marked'

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#33': '!', '#91': '[', '#93': ']' }
const entities = (s) => String(s).replace(/&(amp|lt|gt|quot|apos|nbsp|#39|#33|#91|#93);/g, (all, e) => ENTITIES[e])
// What Markdown leaves in words it didn't read as Markdown.
const bare = (s) => entities(s).replace(/\*\*|__/g, '')
// A tag, to take out (a "<" never starts another inside one, so a run of them is quick).
const TAG = /<[^<>]{0,1000}>/g
const linkable = (href) => /^(https?:|mailto:|#[\w-]+$)/i.test(String(href || ''))

function runs(tokens = [], marks = [], o = {}) {
  const out = []
  // (Code as it's written: "__init__" stays.)
  const text = (s, m = marks, raw = false) => {
    const t = raw ? entities(s) : bare(s)
    if (!t) return
    const last = out.at(-1)
    if (last?.type === 'text' && JSON.stringify(last.marks || []) === JSON.stringify(m)) last.text += t
    else out.push(m.length ? { type: 'text', text: t, marks: m } : { type: 'text', text: t })
  }
  for (const k of tokens) {
    switch (k.type) {
      case 'text': if (k.tokens?.length) out.push(...runs(k.tokens, marks, o)); else text(k.text); break
      case 'escape': text(k.text); break
      case 'strong': out.push(...runs(k.tokens, [...marks, { type: 'bold' }], o)); break
      case 'em': out.push(...runs(k.tokens, [...marks, { type: 'italic' }], o)); break
      case 'del': out.push(...runs(k.tokens, [...marks, { type: 'strike' }], o)); break
      case 'codespan': text(k.text, [...marks, { type: 'code' }], true); break
      case 'br': out.push({ type: 'hardBreak' }); break
      case 'link': out.push(...runs(k.tokens, linkable(k.href) ? [...marks, { type: 'link', attrs: { href: k.href } }] : marks, o)); break
      // A picture in a line of words: its words (its caption), as it can't sit in a line.
      case 'image': text(k.text); break
      case 'html': if (/^<br\s*\/?>$/i.test(k.text.trim())) out.push({ type: 'hardBreak' }); else text(k.text.replace(TAG, '')); break
      default: if (k.tokens) out.push(...runs(k.tokens, marks, o)); else if (k.text) text(k.text)
    }
  }
  // A heading's # or a quote's > the Markdown didn't take (a line the model started with one).
  if (out[0]?.type === 'text') out[0].text = out[0].text.replace(/^\s*(#{1,6}|>)\s+/, '')
  return out.filter((r) => r.type !== 'text' || r.text)
}

const para = (content, attrs = null) => ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content })
const plainOf = (tokens) => runs(tokens).map((r) => r.text || ' ').join('').trim()

// o: { title: the first # heading is the document's title (else Heading 1), shift: headings that
// many levels down (a meeting under the title of several), picture(href, alt): the image node's
// attrs for a picture, or null to leave it out }.
function blocks(tokens = [], o) {
  const out = []
  for (const k of tokens) {
    switch (k.type) {
      case 'heading': {
        const level = Math.min(3, Math.max(o.title && !o.titled ? 0 : 1, k.depth - 1 + (o.shift || 0)))
        if (level === 0) o.titled = true
        const content = runs(k.tokens)
        if (content.length) out.push({ type: 'heading', attrs: { level }, content })
        break
      }
      case 'paragraph': case 'text': {
        const toks = k.tokens || [{ type: 'text', text: k.text }]
        const pics = toks.filter((x) => x.type === 'image')
        // A paragraph of pictures (and nothing else): each on its own, with its caption.
        if (pics.length && toks.every((x) => x.type === 'image' || (x.type === 'text' && !x.text.trim()) || x.type === 'br')) {
          for (const p of pics) { const attrs = o.picture?.(p.href, plainOf(p.tokens || [{ type: 'text', text: p.text }])); if (attrs) out.push({ type: 'image', attrs }) }
          break
        }
        const content = runs(toks)
        if (content.length) out.push(para(content))
        break
      }
      case 'list': {
        const task = k.items.some((x) => x.task)
        const items = k.items.map((x) => {
          const content = blocks(x.tokens.filter((y) => y.type !== 'checkbox'), o)
          return { type: task ? 'taskItem' : 'listItem', ...(task ? { attrs: { checked: !!x.checked } } : {}), content: content.length ? content : [para([])] }
        })
        out.push(task ? { type: 'taskList', content: items } : k.ordered ? { type: 'orderedList', attrs: { start: Number(k.start) || 1 }, content: items } : { type: 'bulletList', content: items })
        break
      }
      case 'table': {
        const row = (cells, head) => ({ type: 'tableRow', content: cells.map((c) => ({ type: head ? 'tableHeader' : 'tableCell', content: [para(runs(c.tokens))] })) })
        out.push({ type: 'table', content: [row(k.header, true), ...k.rows.map((r) => row(r, false))] })
        break
      }
      case 'blockquote': { const content = blocks(k.tokens, o); if (content.length) out.push({ type: 'blockquote', content }); break }
      case 'code': out.push({ type: 'codeBlock', content: k.text ? [{ type: 'text', text: k.text }] : [] }); break
      case 'hr': out.push({ type: 'horizontalRule' }); break
      case 'html': { const t = entities(k.text.replace(/<br\s*\/?>/gi, '\n').replace(TAG, '')).trim(); if (t) out.push(para([{ type: 'text', text: t }])); break }
      default: break
    }
  }
  return out
}

// Markdown as nodes. o: { title, shift, picture } as blocks() takes them; by default a picture of
// the meeting's (captures/…) is kept by its file, its words as its caption.
export function fromMarkdown(md, o = {}) {
  const picture = o.picture || ((href, alt) => (/^captures\/[\w.-]+$/.test(href) ? { ref: href, alt, caption: alt ? [{ type: 'text', text: alt }] : null } : null))
  const nodes = blocks(marked.lexer(String(md || ''), { gfm: true, breaks: true }), { ...o, picture })
  // Under the title: the line of when, how long and who ("**Date:** …"), set quieter, and what it
  // was for (a Smart Summary's purpose), set apart as its lead. Under a meeting's title among
  // several, its line of when and who too.
  const facts = (n) => { const first = n?.type === 'paragraph' && n.content?.[0]; return !!first?.marks?.some((m) => m.type === 'bold') && /^(Date|When|Meetings):?$/.test(first.text.trim()) }
  const at = nodes.findIndex((n) => n.type === 'heading')
  for (let i = at + 1; at >= 0 && nodes[at].attrs.level === 0 && nodes[i]?.type === 'paragraph'; i++) nodes[i].attrs = { ...nodes[i].attrs, ...(facts(nodes[i]) ? { facts: true } : { lead: true }) }
  nodes.forEach((n, i) => { if (i > 0 && nodes[i - 1].type === 'heading' && facts(n)) n.attrs = { ...n.attrs, facts: true } })
  return nodes
}

// The meeting in time order (server meetings.js timelineOf): a heading where each section starts;
// each turn under who spoke, in bold, and when, quieter ("Priya Shah  0:12"), kept on one page; a
// picture of the screen as wide as the page with its time and note under it; a note you wrote then,
// set apart as a quote. level: the sections' headings.
export function timelineNodes(timeline = [], { level = 2 } = {}) {
  const out = []
  for (const l of timeline) {
    if (l.head != null) { out.push({ type: 'heading', attrs: { level: Math.min(3, level) }, content: [{ type: 'text', text: l.head || ' ' }] }); continue }
    const label = [{ type: 'text', text: l.label, marks: [{ type: 'bold' }] }, { type: 'text', text: `  ${l.t}`, marks: [{ type: 'muted' }] }]
    if (l.kind === 'pic') { out.push({ type: 'image', attrs: { ref: l.pic, wide: true, alt: [l.label, l.t, l.text].filter(Boolean).join(' '), caption: [...label, ...(l.text ? [{ type: 'text', text: `  ${l.text}` }] : [])] } }); continue }
    const p = para([...label, { type: 'hardBreak' }, { type: 'text', text: String(l.text || '') }], { keep: true })
    out.push(l.kind === 'note' ? { type: 'blockquote', content: [p] } : p)
  }
  return out
}

// A meeting as its export has it (server meetings.js exportOf: its title, when, how long and who,
// summary, notes, action items, decisions, files, then the transcript): shift its headings down
// under the title of several, newPage on a page of its own, anchor where the contents link to.
export function meetingNodes(r, { shift = 0, newPage = false, anchor = null, transcript = true } = {}) {
  const nodes = fromMarkdown(r.markdown, { title: !shift, shift })
  if (transcript) nodes.push(...timelineNodes(r.timeline, { level: 2 + shift }))
  else { const i = nodes.findLastIndex((n) => n.type === 'heading' && /^(Transcript|From the screen)$/.test(n.content?.[0]?.text || '')); if (i >= 0 && i === nodes.length - 1) nodes.pop() }
  if (nodes[0]?.type === 'heading') nodes[0].attrs = { ...nodes[0].attrs, ...(newPage ? { newPage: true } : {}), ...(anchor ? { anchor } : {}) }
  return nodes
}

// A Smart Summary (server/meetsmart.js) as nodes: its pictures by the ids it names (pic:p3), each
// the meeting's file with its caption and, quieter, its time; one it doesn't know is left out.
const clock = (s) => { const t = Math.max(0, Math.round(Number(s) || 0)); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); const ss = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}` }
export function smartNodes(s, { shift = 0, newPage = false, anchor = null } = {}) {
  const pics = new Map((s?.pics || []).map((p) => [`pic:${p.id}`, p]))
  const picture = (href, alt) => {
    const p = pics.get(href)
    if (!p) return null
    const words = alt || p.caption || ''
    return { ref: p.file, wide: true, alt: words, caption: [...(words ? [{ type: 'text', text: words }] : []), ...(p.t != null ? [{ type: 'text', text: `${words ? '  ' : ''}${clock(p.t)}`, marks: [{ type: 'muted' }] }] : [])] }
  }
  const nodes = fromMarkdown(s?.markdown || '', { title: !shift, shift, picture })
  if (nodes[0]?.type === 'heading') nodes[0].attrs = { ...nodes[0].attrs, ...(newPage ? { newPage: true } : {}), ...(anchor ? { anchor } : {}) }
  return nodes
}

// A contents list of meetings, each its title linked to where it starts (#anchor), then when and
// how long, quieter ("Kickoff, Thursday, 10 December 2026, 10:00, 42 min"): [{ anchor, title, when }].
export function contentsNodes(items, { heading = 'Contents', level = 1 } = {}) {
  const link = (x) => (x.anchor ? [{ type: 'link', attrs: { href: `#${x.anchor}` } }] : [])
  return [
    { type: 'heading', attrs: { level }, content: [{ type: 'text', text: heading }] },
    { type: 'orderedList', attrs: { start: 1 }, content: items.map((x) => ({ type: 'listItem', content: [para([{ type: 'text', text: x.title, ...(x.anchor ? { marks: link(x) } : {}) }, ...(x.when ? [{ type: 'text', text: `, ${x.when}`, marks: [{ type: 'muted' }] }] : [])])] })) },
  ]
}

// Every picture a document asks for, by its file: the nodes to fill in (src or data, width, height).
export function picturesIn(nodes) {
  const out = []
  const walk = (n) => { if (n.type === 'image' && n.attrs?.ref) out.push(n); for (const k of n.content || []) walk(k) }
  for (const n of nodes) walk(n)
  return out
}
// Without the pictures that couldn't be read (lost), and a list left with nothing in it.
export function prune(nodes) {
  const keep = (n) => !n.lost
  const walk = (n) => (n.content ? { ...n, content: n.content.filter(keep).map(walk) } : n)
  return nodes.filter(keep).map(walk)
}
// The words of a document, as plain text: for a summary's Copy, and for a test to read.
export function plainText(nodes) {
  const out = []
  const line = (n) => (n.content || []).map((r) => (r.type === 'hardBreak' ? '\n' : r.text || '')).join('')
  const walk = (n, pre = '') => {
    if (n.type === 'heading' || n.type === 'paragraph') out.push(`${pre}${line(n)}`)
    else if (n.type === 'image') out.push((n.attrs?.caption || []).map((r) => r.text || '').join(''))
    else if (n.type === 'tableRow') out.push((n.content || []).map((c) => (c.content || []).map(line).join(' ')).join(' | '))
    else for (const k of n.content || []) walk(k, n.type === 'listItem' || n.type === 'taskItem' ? '- ' : pre)
  }
  for (const n of nodes) walk(n)
  return out.join('\n')
}

// A document's links to places in itself (#m1: a contents list's to where each meeting starts) as
// plain words, for one that's made on its own (a Smart Summary across meetings by itself).
export function withoutAnchors(nodes) {
  const walk = (n) => {
    if (n.type === 'text' && n.marks?.some((m) => m.type === 'link' && String(m.attrs?.href || '').startsWith('#'))) {
      const marks = n.marks.filter((m) => !(m.type === 'link' && String(m.attrs?.href || '').startsWith('#')))
      return marks.length ? { ...n, marks } : { type: 'text', text: n.text }
    }
    return n.content ? { ...n, content: n.content.map(walk) } : n
  }
  return nodes.map(walk)
}

// A Smart Summary's Markdown as it's kept (server/meetsmart.js, in a worker: marked can take a
// while on text made to be slow): what it says left as written, but
//   - HTML (a tag, a block of it) kept as words, its "<" written as "&lt;" (which a link written
//     just before it can't take, as it can a backslash), never as HTML;
//   - a picture kept only when it's one of the meeting's, by an id it was offered (pic:p3), once,
//     most at most, its caption tidied (else its note, else when it was); any other picture (from
//     elsewhere, by reference, a path) is its words;
//   - a link reference ("[r]: https://…") taken out.
// all: the pictures offered ([{ id, cid, file, t, v, note, kind }]). { markdown, pics, sure }: sure
// false when something couldn't be placed as read (then every "<" is escaped and every picture is
// words, which is safe whatever it was).
const clockOf = (s) => { const t = Math.max(0, Math.round(Number(s) || 0)); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); const ss = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}` }
const escMd = (s) => String(s).replace(/[\\[\]]/g, (c) => `\\${c}`)
export function cleanSmart(md, all = [], { most = 8 } = {}) {
  const src = String(md || '').replace(/\r\n?/g, '\n')
  const byId = new Map(all.map((p) => [p.id, p]))
  const used = []
  const edits = []
  let cur = 0
  let sure = true
  const childrenOf = (t) => (t.type === 'list' ? t.items : t.type === 'table' ? [...t.header, ...t.rows.flat()].flatMap((c) => c.tokens || []) : t.tokens || [])
  const swap = (t, top) => {
    if (t.type === 'html') return t.raw.replace(/</g, '&lt;')
    if (t.type === 'def') return ''
    const id = /^pic:(p\d{1,3})$/.exec(String(t.href || '').trim())?.[1]
    const p = id && byId.get(id)
    if (!p || used.some((u) => u.id === id) || used.length >= most) return escMd(String(t.text || '').replace(/\s+/g, ' ').trim())
    const caption = String(t.text || '').replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160) || p.note || (p.kind === 'paste' ? `Picture at ${clockOf(p.t)}` : `The screen at ${clockOf(p.t)}`)
    used.push({ id, cid: p.cid, file: p.file, t: p.t, v: p.v, caption })
    return top ? `\n\n![${caption}](pic:${id})\n\n` : `![${caption}](pic:${id})`
  }
  const walk = (tokens, top) => {
    for (const t of tokens) {
      if (!t.raw) { if (t.tokens) walk(t.tokens, false); continue }
      const at = src.indexOf(t.raw, cur)
      if (at < 0) { sure = false; continue }
      if (t.type === 'html' || t.type === 'image' || t.type === 'def') { edits.push([at, at + t.raw.length, swap(t, top)]); cur = at + t.raw.length; continue }
      const kids = childrenOf(t)
      if (kids.length) { cur = at; walk(kids, top && t.type === 'paragraph'); cur = Math.max(cur, at + t.raw.length) } else cur = at + t.raw.length
    }
  }
  let tokens = []
  try { tokens = marked.lexer(src, { gfm: true }) } catch { sure = false }
  walk(tokens, true)
  let out = ''
  let i = 0
  for (const [a, b, to] of edits) { out += src.slice(i, a) + to; i = b }
  out = (out + src.slice(i)).replace(/\n{3,}/g, '\n\n').trim()
  // Read again: anything still HTML, a picture that isn't one of its own, or a reference, and it's
  // made words throughout instead.
  let left = !sure
  if (!left) marked.walkTokens(marked.lexer(out, { gfm: true }), (t) => { if (t.type === 'html' || t.type === 'def' || (t.type === 'image' && !/^pic:p\d{1,3}$/.test(String(t.href || '').trim()))) left = true })
  if (left) return { markdown: src.replace(/</g, '&lt;').replace(/!\[/g, '&#33;[').replace(/^( {0,3})\[([^\]\n]{1,300})\]:/gm, '$1&#91;$2]:').trim(), pics: [], sure: false }
  return { markdown: out, pics: used, sure: true }
}
