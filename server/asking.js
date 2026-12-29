// Whether an agent waits on an answer, as its screen shows it: a permission, a choice, a yes or no.
// One reader for its state (runtime/builtin.js), for the queue (queue.js), and for a message about to
// be typed in (promptsafe.js): typed into a question, its Enter would answer it. It reads any agent's
// screen, also of one whose input box Bridge AI can't read. In doubt it's a question: a message then
// waits until it's answered.
import { adapter } from './agents.js'
import { promptUp } from '../src/components/questionParse.js'

// eslint-disable-next-line no-control-regex
const plain = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '').replace(/\r/g, '')
const last = (screen, n) => plain(screen).split('\n').filter((l) => l.trim()).slice(-n)

// What a question has: the key that answers it, a picked choice, a yes or no to type.
const ANSWERED_BY = /\b(?:enter|return)\s+(?:to\s+)?(?:continue|confirm|select|submit|choose|approve|accept|allow)\b|[[(]y\/n\b[^\])\n]{0,20}[\])]|\(y\)es\s*\/\s*\(n\)o|[❯›▶▸●◉→]\s*\[?\d+[.)\]]|Review your answers/i
// What it asks with, which its reply can say too ("Which way do you want to take?").
const WORDS = /do you want to|allow .* \?|trust (?:this|the files in this) folder/gi
const worded = (lines) => lines.some((l) => l.search(WORDS) >= 0)
// Choices without a number: one picked (❯ Allow), another beside it that says the other way.
const ROW = /^[\s│┃|]*([❯›>▶▸●◉→])?[\s○◯•◇\-*]*(?:\[[ x\w]?\]\s*|\d+[.)]\s*)?(yes|allow|approve|accept|always|proceed|run|trust|no|deny|reject|cancel|skip|decline|don['’]t)\b/i
const NO = /^(?:no|deny|reject|cancel|skip|decline|don)/i
function choices(lines) {
  const rows = lines.map((l) => ROW.exec(l))
  const end = rows.findLastIndex(Boolean)
  // (At the foot of its screen: a menu answered before is further up, with more under it.)
  if (end < 0 || lines.length - 1 - end > 3) return false
  const near = rows.slice(Math.max(0, end - 7)).filter(Boolean)
  return near.some((m) => m[1]) && near.some((m) => NO.test(m[2])) && near.some((m) => !NO.test(m[2]))
}

// Its message box at the foot of its screen: a line with only its ❯ or > before what's typed or its
// hint, with an edge above and below it. (An agent hides it, or draws its question in its place, while
// it asks.) bare: such a line without edges too, which says less.
const BOX_LINE = /^[\s│┃|]*(?:\(\s?o\)|\w{0,12})[>❯›→](?=\s|$)/i
const EDGE = /^[\s╭┌╰└├│┃|]*[─━═▀▄]{8,}/
function boxAt(lines, { bare = false } = {}) {
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 7); i--) {
    if (!BOX_LINE.test(lines[i]) || ROW.test(lines[i]) || /^[\s│┃|]*[>❯›→]\s*\[?\d+[.)\]]/.test(lines[i])) continue
    if (bare) return i
    const under = lines.slice(i + 1).findIndex((l) => EDGE.test(l))
    return EDGE.test(lines[i - 1] || '') && under >= 0 ? i : -1
  }
  return -1
}

// screen: as read, with its colours or without. Not for an agent whose own box Bridge AI reads
// (promptsafe.js readsBox: its box showing or not says it).
export function asking(kind, screen) {
  const a = adapter(kind)
  if (a.prompt === 'screen') return promptUp(screen)
  const lines = last(screen, 14)
  // (Its own words for it, less those its reply can say too.)
  const own = !!a.asks?.test(lines.slice(-6).join('\n').replace(WORDS, ' '))
  const asks = (l) => ANSWERED_BY.test(l.join('\n')) || choices(l)
  // Its own box up: what's above it is what it said.
  const box = boxAt(lines)
  if (box >= 0) { const under = lines.slice(box + 1); return own || asks(under) || worded(under) }
  if (own || asks(lines)) return true
  // No more than words, over a line it takes messages on (or its own sign that its box is up).
  const line = boxAt(lines, { bare: true })
  if (line >= 0) return worded(lines.slice(line + 1))
  return worded(lines) && !a.drawn?.test(lines.join('\n'))
}
