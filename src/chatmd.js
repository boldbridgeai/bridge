// What an agent's reply is made of, as Chat draws it (Console.jsx RichText): between its code fences,
// lines of text, headings (#), tables (| a | b | over |---|---|) and lists. A list is its run of
// items ("- ", "* ", "+ ", "1. " or "1) "), each with the lines indented under it, and lists inside
// it: an item indented two or more spaces past the one before it (a tab counts as four) is in that
// one's list. A blank line or a line that isn't indented ends the list. Code is never read here:
// RichText takes the fences out first, so "- x" in a code block stays code.
//
//   chatBlocks(text) -> [{ type: 'line', text, heading }, { type: 'table', rows }, { type: 'list', list }]
//     list: { ordered, start, items: [{ text, lists: [list] }] }
// Only text comes out, never HTML: RichText makes the elements.

const ITEM = /^( *)([-*+]|\d{1,9}[.)])[ \t]+(\S.*)$/
const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-{2,}/
const untab = (s) => s.replace(/^[ \t]+/, (w) => w.replace(/\t/g, '    '))
const indentOf = (s) => untab(s).match(/^ */)[0].length

function itemOf(line) {
  const m = ITEM.exec(untab(line))
  if (!m) return null
  const ordered = /\d/.test(m[2])
  return { indent: m[1].length, ordered, n: ordered ? parseInt(m[2], 10) : null, text: m[3] }
}

// The list that starts at lines[i]: { list, next } (next: the first line after it).
function listAt(lines, i) {
  const first = itemOf(lines[i])
  const root = { ordered: first.ordered, start: first.n ?? 1, items: [], indent: first.indent }
  const open = [root] // the lists an item can still go in, the innermost last
  let last = null // the last item, for the lines indented under it
  for (; i < lines.length; i++) {
    const line = lines[i]
    const it = itemOf(line)
    if (!it) {
      // A line indented under the last item carries it on; anything else ends the list.
      if (last && line.trim() && indentOf(line) >= open.at(-1).indent + 2) { last.text += `\n${line.trim()}`; continue }
      break
    }
    // Out of the lists it's two or more spaces less indented than (never out of the first).
    while (open.length > 1 && it.indent <= open.at(-1).indent - 2) open.pop()
    let list = open.at(-1)
    const prev = list.items.at(-1)
    if (prev && it.indent >= list.indent + 2) {
      // In a list of its own, inside the item before it.
      list = { ordered: it.ordered, start: it.n ?? 1, items: [], indent: it.indent }
      prev.lists.push(list)
      open.push(list)
    } else if (it.ordered !== list.ordered) {
      // The other kind at the same depth: a list of that kind beside it.
      if (open.length === 1) break
      open.pop()
      const parent = open.at(-1).items.at(-1)
      list = { ordered: it.ordered, start: it.n ?? 1, items: [], indent: it.indent }
      parent.lists.push(list)
      open.push(list)
    }
    last = { text: it.text, lists: [] }
    list.items.push(last)
  }
  const clean = (l) => ({ ordered: l.ordered, start: l.start, items: l.items.map((x) => ({ text: x.text, lists: x.lists.map(clean) })) })
  return { list: clean(root), next: i }
}

export function chatBlocks(text) {
  const lines = String(text ?? '').split('\n')
  const out = []
  for (let i = 0; i < lines.length;) {
    if (TABLE_ROW.test(lines[i]) && TABLE_RULE.test(lines[i + 1] || '')) {
      const rows = []
      while (i < lines.length && TABLE_ROW.test(lines[i])) rows.push(lines[i++])
      out.push({ type: 'table', rows })
      continue
    }
    if (itemOf(lines[i])) {
      const { list, next } = listAt(lines, i)
      out.push({ type: 'list', list })
      i = next
      continue
    }
    const h = lines[i].match(/^#{1,4}\s+(.*)/)
    out.push(h ? { type: 'line', text: h[1], heading: true } : { type: 'line', text: lines[i], heading: false })
    i++
  }
  return out
}
