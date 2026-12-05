// What an agent's reply is made of, as Chat draws it (src/chatmd.js, Console.jsx RichText), with no
// browser: lines, headings and tables as before; lists of "- ", "* ", "+ " and numbered items ("1."
// and "1)"), a numbered one starting where it starts; lists inside an item, two or four spaces in or
// a tab; a line indented under an item carrying it on; a blank line, or a line that isn't indented,
// ending a list; the other kind beside it a list of its own; and what only looks like a list ("-1",
// "*note*", "---") left as a line. Code isn't read here (RichText takes the fences out first): the
// app's side of that, a code block's "- " lines staying code, is in demo-ui.
import { checks } from '../lib/harness.mjs'
import { chatBlocks } from '../../src/chatmd.js'

const { ok, done } = checks('chat-markdown')
const kinds = (t) => chatBlocks(t).map((b) => b.type)
const listOf = (t) => chatBlocks(t).find((b) => b.type === 'list')?.list
const texts = (l) => l.items.map((i) => i.text)

try {
  // Lines and headings as before; tables too.
  ok(JSON.stringify(chatBlocks('One\n## Two\n')) === JSON.stringify([{ type: 'line', text: 'One', heading: false }, { type: 'line', text: 'Two', heading: true }, { type: 'line', text: '', heading: false }]), 'lines and a heading, as before', chatBlocks('One\n## Two\n'))
  ok(kinds('Where:\n\n| a | b |\n|---|---|\n| 1 | 2 |\nAfter').join() === 'line,line,table,line', 'a table, as before', kinds('Where:\n\n| a | b |\n|---|---|\n| 1 | 2 |\nAfter'))

  // A list of items, between lines.
  const started = 'Started four agents:\n\n- **Fix login redirect** in acme-shop.\n* Refactor billing tests.\n+ Update README.\n\nI will tell you.'
  ok(kinds(started).join() === 'line,line,list,line,line', 'a list between lines, its blank lines kept as lines', kinds(started))
  const l1 = listOf(started)
  ok(!l1.ordered && texts(l1).join('|') === '**Fix login redirect** in acme-shop.|Refactor billing tests.|Update README.', 'its items, with their own words (bold and all) for the line to draw', l1)

  // Numbered, starting where it starts, with ")" too.
  const n = listOf('1. One\n2. Two\n3. Three')
  ok(n.ordered && n.start === 1 && n.items.length === 3, 'a numbered list', n)
  ok(listOf('3) Third\n4) Fourth').start === 3, 'one that starts at 3 starts at 3, with ")" after its numbers too')

  // Nested: two spaces, four spaces, a tab; back out again.
  const two = listOf('- a\n  - b\n  - c\n- d')
  ok(texts(two).join() === 'a,d' && texts(two.items[0].lists[0]).join() === 'b,c', 'a list two spaces in is inside the item before it, and back out again', two)
  const four = listOf('1. a\n    - b\n        - c\n2. d')
  ok(four.ordered && texts(four).join() === 'a,d' && !four.items[0].lists[0].ordered && texts(four.items[0].lists[0].items[0].lists[0]).join() === 'c', 'four spaces in, two deep, inside a numbered one', four)
  const tab = listOf('- a\n\t- b')
  ok(texts(tab.items[0].lists[0]).join() === 'b', 'a tab in too', tab)
  ok(texts(listOf('- a\n - b')).join() === 'a,b', 'one space in is the same list')

  // A line indented under an item carries it on; one that isn't ends the list.
  const on = chatBlocks('1. The fix\n   and why it works\nAfter')
  ok(on[0].list.items[0].text === 'The fix\nand why it works' && on[1].type === 'line' && on[1].text === 'After', 'a line indented under an item carries it on, and a line that isn\'t ends the list', on)

  // The other kind beside it: a list of its own, at the top and inside an item.
  ok(kinds('- a\n- b\n1. c').join() === 'list,list', 'a numbered list after a list of items is a list of its own')
  const mixed = listOf('- a\n  - b\n  1. c')
  ok(mixed.items[0].lists.length === 2 && mixed.items[0].lists[1].ordered, 'and inside an item, beside the other', mixed)

  // A blank line ends a list; a numbered one after it carries on its numbers.
  const apart = chatBlocks('1. a\n\n2. b').filter((b) => b.type === 'list')
  ok(apart.length === 2 && apart[1].list.start === 2, 'items a blank line apart are lists of their own, the second numbered on', apart)

  // What only looks like a list.
  ok(kinds('-1 is less than zero\n*note* this\n---\n2024 was a year').every((k) => k === 'line'), 'what only looks like a list ("-1", "*note*", "---", a year) stays a line', chatBlocks('-1 is less than zero\n*note* this\n---\n2024 was a year'))
  ok(kinds('-\n- ').every((k) => k === 'line'), 'a marker with nothing after it stays a line')
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
}
process.exit(done().fail ? 1 : 0)
