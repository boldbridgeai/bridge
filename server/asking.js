// Whether an agent waits on an answer, as its screen shows it: a permission, a choice, a yes or no.
// One reader for its state (runtime/builtin.js), for the queue (queue.js), and for a message about to
// be typed in (promptsafe.js): typed into a question, its Enter would answer it. It reads any agent's
// screen, also of one whose input box Bridge AI can't read, and knows a question by its shape.
// With its own message box up, what's over that is what it said, whatever words are in it, and only
// what's under it is read: a question takes the box's place. With no box to be seen, all of the
// screen's foot is read, and in doubt it's a question: a message then waits, with a way out in Chat.
import { adapter } from './agents.js'
import { promptUp } from '../src/components/questionParse.js'

// eslint-disable-next-line no-control-regex
const plain = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '').replace(/\r/g, '')
// Whether two reads of a screen say the same, but for how wide a gap is, colours and a cursor at a line's end: what's
// sent anyway goes only to what was on show when it was pressed (index.js).
const says = (s) => plain(s).split('\n').map((l) => l.replace(/[█▉▊▋▌▍▎▏]\s*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
export const sameScreen = (a, b) => !!says(a) && says(a) === says(b)

// Its lines with something on them, the last 60, each with whether a blank one is over it (gap).
function rowsOf(screen) {
  const out = []
  let gap = false
  for (const l of plain(screen).split('\n')) { if (l.trim()) { out.push({ l, gap }); gap = false } else gap = true }
  return out.slice(-60)
}
const words = (rows) => rows.map((r) => r.l)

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
const asks = (lines) => ANSWERED_BY.test(lines.join('\n')) || choices(lines)

// ---------- its message box ----------
// An edge of it: a rule, or a frame's top or bottom, with a few words in it at most.
const RULES = /[─━═▀▄]/g
const isEdge = (l) => /^[\s│┃|]*[╭┌╰└├┏┗╔╚╹]?[─━═▀▄]/.test(l) && (l.match(RULES) || []).length >= 8 && l.replace(RULES, '').trim().length <= 40
// A line that takes what's typed: only its ❯ or > before what's in it, or its hint.
const BOX_LINE = /^[\s│┃|]*(?:\(\s?o\)|\w{0,12})[>❯›→](?=\s|$)/i
const NUMBERED = /^[\s│┃|]*([❯›>▶▸●◉→])?\s*\[?\d+[.)\]]\s/
const blank = (l) => !l.replace(/[\s│┃|]/g, '')
// An answer in a list of them, not picked: a few words, not a sentence of its reply that begins with No.
const isAnswer = (l) => { const m = ROW.exec(l) || NUMBERED.exec(l); return !!m && !m[1] && l.trim().length <= 100 && !/\?[\s│┃|]*$|[.!?]["')]?\s+[^\s│┃|]/.test(l.replace(/^[\s│┃|]*\d+[.)]\s*/, '')) }
// Whether there's one by the lines from i to j: over them with nothing between (past a blank line it's what
// the agent said), or under them, before an edge.
function answersBy(rows, i, j = i) {
  for (let k = i; k > 0 && k > i - 4 && !rows[k].gap && !isEdge(rows[k - 1].l); k--) if (isAnswer(rows[k - 1].l)) return true
  for (let k = j + 1; k < rows.length && k < j + 5 && !isEdge(rows[k].l); k++) if (isAnswer(rows[k].l)) return true
  return false
}
const edgeUnder = (rows, i) => { for (let k = i + 1; k < rows.length; k++) if (isEdge(rows[k].l)) return k; return -1 }
const edgeOver = (rows, i) => { for (let k = i - 1; k >= 0; k--) if (isEdge(rows[k].l)) return k; return -1 }
// Whether what's typed goes on this line, not the choice that's picked in a list ("❯ Yes", "❯ 1. Yes").
function takesTyping(rows, i) {
  const { l } = rows[i]
  if (!BOX_LINE.test(l)) return false
  const framed = i > 0 && isEdge(rows[i - 1].l) && edgeUnder(rows, i) > 0
  // (An arrow with no edge over it is a line about a file or a command, as OpenCode's are.)
  if (!framed && /^[\s│┃|]*→/.test(l)) return false
  if (NUMBERED.test(l)) return framed && !answersBy(rows, i)
  return !ROW.test(l) || !answersBy(rows, i)
}
// The message box at the foot of its screen, and what's the agent's own there: { at: its first line, under:
// what's under it, inside: what's in it past its first line, open: no edge under it }, or null where none is
// to be seen. (An agent hides it, or draws its question in its place, while it asks.)
function boxOf(kind, rows) {
  const { drawn } = adapter(kind)
  // (One that says itself its box is up, at its foot: OpenCode's, a block with a bar down its left.)
  if (drawn && rows.slice(-4).some((r) => drawn.test(r.l))) {
    let end = rows.length - 1
    while (end >= 0 && end > rows.length - 6 && !/^\s*╹/.test(rows[end].l)) end--
    if (end >= 0 && /^\s*╹/.test(rows[end].l)) {
      let at = end
      while (at > 0 && /^\s*┃/.test(rows[at - 1].l) && !rows[at].gap) at--
      return { at, under: rows.slice(at), inside: [] }
    }
    return { at: rows.length - 1, under: [], inside: rows.slice(-14), signs: rows.slice(-6) }
  }
  const last = rows.length - 1
  // An empty one, with no sign before what's typed.
  for (let j = last; j > Math.max(0, last - 8); j--) {
    if (!isEdge(rows[j].l)) continue
    const i = edgeOver(rows, j)
    if (i >= 0 && j - i > 1 && rows.slice(i + 1, j).every((r) => blank(r.l))) return { at: i + 1, under: rows.slice(j + 1), inside: [] }
    break
  }
  for (let p = last; p > Math.max(-1, last - 7); p--) {
    if (!takesTyping(rows, p)) continue
    const j = edgeUnder(rows, p), i = j < 0 ? -1 : edgeOver(rows, p)
    if (i >= 0 && takesTyping(rows, i + 1)) return { at: i + 1, under: rows.slice(j + 1), inside: rows.slice(i + 2, j) }
    return { at: p, under: rows.slice(p + 1), inside: [], open: true }
  }
  // One with a long message in it.
  for (let j = last; j > Math.max(0, last - 8); j--) {
    if (!isEdge(rows[j].l)) continue
    const i = edgeOver(rows, j)
    return i >= 0 && takesTyping(rows, i + 1) ? { at: i + 1, under: rows.slice(j + 1), inside: rows.slice(i + 2, j) } : null
  }
  return null
}

// ---------- a message in it ----------
// The same text however its box wraps it: without its blanks, its box's own lines, a cursor.
const bare = (s) => String(s || '').replace(/[\s│┃|>❯›→█▉▊▋▌▍▎▏]/g, '')
const SIGN = /^[\s│┃|]*(?:(?:\(\s?o\)|\w{0,12})[>❯›→](?=\s|$))?/i
// Where a message that was typed in stands in its box: its first line and its last, all of it, or what
// shows of a long one. Null where it isn't there, or where it can't be told from a list's own answers.
function placeOf(rows, text) {
  const all = bare(text)
  if (!all) return null
  for (let j = rows.length - 1; j >= 0; j--) {
    if (!bare(rows[j].l) || isEdge(rows[j].l)) continue
    let got = ''
    for (let i = j; i >= 0 && !isEdge(rows[i].l); i--) {
      const { l } = rows[i], framed = i > 0 && isEdge(rows[i - 1].l)
      // (Its box's own sign can have letters: Goose's "( O)>", Aider's "architect>".)
      const signed = bare(l.replace(SIGN, '')) + got
      got = signed === all ? signed : bare(l) + got
      if (!all.endsWith(got)) break
      if (got !== all && !((framed || i === 0) && got.length >= 40)) continue
      if (!framed && i > 0 && !BOX_LINE.test(l) && !/^\s*[│┃]/.test(l)) continue
      return (ROW.test(l) || NUMBERED.test(l)) && answersBy(rows, i, j) ? null : { i, j }
    }
  }
  return null
}
const without = (rows, { i, j }) => [...rows.slice(0, i), { l: SIGN.exec(rows[i].l)[0] || ' ', gap: rows[i].gap }, ...rows.slice(j + 1)]

// ---------- what it all says ----------
// screen: as read, with its colours or without. mine: a message that was typed in and not sent, which is
// no question of its. Not for an agent whose own box Bridge AI reads (promptsafe.js readsBox: its box
// showing or not says it).
function look(kind, screen, mine) {
  const rows = rowsOf(screen), at = mine ? placeOf(rows, mine) : null
  const left = at ? without(rows, at) : rows
  return { rows: left, box: boxOf(kind, left), has: !!at }
}
export function asking(kind, screen, mine = null) {
  const a = adapter(kind)
  const { rows, box } = look(kind, screen, mine)
  if (a.prompt === 'screen') { const lines = words(rows.slice(-14)); return promptUp(screen) || (!box && (asks(lines) || worded(lines))) }
  if (a.dialog?.test(words(rows).join('\n'))) return true
  // (Its own words for it, less those its reply can say too.)
  const own = (lines) => !!a.asks?.test(lines.join('\n').replace(WORDS, ' '))
  if (!box) { const lines = words(rows.slice(-14)); return own(lines.slice(-6)) || asks(lines) || worded(lines) }
  const under = words(box.under), over = rows[box.at - (box.open ? 1 : 2)]?.l || ''
  if (own(under) || asks(under) || worded(under) || choices(words(box.inside))) return true
  if (box.signs) return own(words(box.signs))
  // (Its own line over its box that says it waits: Grok Build's. A yes or no typed on the line under what
  // it asks: Kiro CLI's.)
  return !!a.waits?.test(over) || (!!box.open && /[[(]y\/n\b[^\])\n]{0,20}[\])]:\s*$/i.test(over))
}

// Its message box, and nothing asked under it: what's typed is a message. For Antigravity CLI, whose
// questions are read as its card is (promptUp).
export const boxFree = (kind, screen) => { const { box } = look(kind, screen); return !!box && !box.open && !asks(words(box.under)) && !promptUp(screen) }
// What's the agent's own at the foot of its screen: what's under its box, or all of it.
export const footOf = (kind, screen) => { const { rows, box } = look(kind, screen); return words(box ? box.under : rows.slice(-14)).join('\n') }
// Whether a message that was typed in and not sent is still in its box: true, false (its box is there
// without it), or null (no box to be seen).
export const boxHas = (kind, screen, text) => { const { box, has } = look(kind, screen, text); return !box ? null : has }
