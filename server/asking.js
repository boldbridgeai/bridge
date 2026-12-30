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

// Its lines with something on them, the last 60, each with whether a blank one is over it (gap), and as it
// came, with its colours (raw).
// (hollow: over that line, or at the foot (rows.hollow), a blank one is on a colour or has a cursor drawn on it, and what's
// round it isn't: a box with nothing in it.)
function rowsOf(screen) {
  const out = []
  let gap = false, hollow = false
  const shut = (raw) => hollow && !litBox(out.at(-1)?.raw) && !litBox(raw)
  for (const raw of String(screen || '').split('\n')) {
    const l = plain(raw).slice(0, LONG)
    if (l.trim()) { out.push({ l, gap, raw, hollow: shut(raw) }); gap = hollow = false } else { gap = true; hollow ||= ESC.test(raw) && drawn(raw).some((c) => c.lit) }
  }
  const rows = out.slice(-60)
  rows.hollow = shut('')
  return rows
}
const ESC = /\x1b\[/ // eslint-disable-line no-control-regex
const words = (rows) => rows.map((r) => r.l)
// (A line longer than any terminal's is read as far as this.)
const LONG = 400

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
// What a long paste, or a file, is folded into in a box: "[Pasted text #1 +30 lines]", "[Image #1]", "paste_1.txt (30 lines)".
const FOLD = /\bpast(?:e|ed)\b|\bpaste_|[[(<][^\])>\n]{0,60}(?:#\s?\d|\b(?:image|file|attach\w*|screenshot)\b|\d\s*(?:lines?|chars?|characters|words|kb)\b)[^\])>\n]{0,60}[\])>]/i
const folded = (l) => { const x = l.replace(/[│┃|]/g, ' ').trim(); return FOLD.test(x) && x.replace(/[[(<][^\])>\n]*[\])>]|\bpaste_\w+(?:\.\w+)?/gi, '').replace(/[^\p{L}\p{N}]/gu, '').length <= 4 }
// The message box at the foot of its screen, and what's the agent's own there: { at: its first line, end: the
// line after its last, under: what's under it, inside: what's in it past its first line, open: no edge under
// it }, or null where none is to be seen. (An agent hides it, or draws its question in its place, while it asks.)
function boxOf(kind, rows) {
  const { drawn } = adapter(kind)
  // (One that says itself its box is up, at its foot: OpenCode's, a block with a bar down its left.)
  if (drawn && rows.slice(-4).some((r) => drawn.test(r.l))) {
    let end = rows.length - 1
    while (end >= 0 && end > rows.length - 6 && !/^\s*╹/.test(rows[end].l)) end--
    if (end >= 0 && /^\s*╹/.test(rows[end].l)) {
      let at = end
      while (at > 0 && /^\s*┃/.test(rows[at - 1].l) && !rows[at].gap) at--
      return { at, end, under: rows.slice(at), inside: [] }
    }
    return { at: rows.length - 1, end: rows.length, under: [], inside: rows.slice(-14), signs: rows.slice(-6) }
  }
  const last = rows.length - 1
  // An empty one, with no sign before what's typed. (Or with only what a long paste is folded into.)
  for (let j = last; j > Math.max(0, last - 8); j--) {
    if (!isEdge(rows[j].l)) continue
    const i = edgeOver(rows, j)
    if (i >= 0 && j - i > 1 && rows.slice(i + 1, j).every((r) => blank(r.l) || folded(r.l))) return { at: i + 1, end: j, under: rows.slice(j + 1), inside: [] }
    break
  }
  const band = bandOf(rows)
  for (let p = last; p > Math.max(-1, last - 7); p--) {
    if (!takesTyping(rows, p)) continue
    const j = edgeUnder(rows, p), i = j < 0 ? -1 : edgeOver(rows, p)
    if (i >= 0 && takesTyping(rows, i + 1)) return { at: i + 1, end: j, under: rows.slice(j + 1), inside: rows.slice(i + 2, j) }
    // (A list with one picked, and one of those further down: that's its reply's.)
    if (band?.at > p && picked(rows, 0, p)) return band
    return { at: p, end: p + 1, under: rows.slice(p + 1), inside: [], open: true }
  }
  // One with a long message in it.
  for (let j = last; j > Math.max(0, last - 8); j--) {
    if (!isEdge(rows[j].l)) continue
    const i = edgeOver(rows, j)
    if (i >= 0 && takesTyping(rows, i + 1)) return { at: i + 1, end: j, under: rows.slice(j + 1), inside: rows.slice(i + 2, j) }
    break
  }
  if (band) return band
  // (None by its shape: where the words that were typed in stand, by themselves.)
  const p = rows.findLastIndex((r) => r.typed)
  return p < 0 ? null : { at: p, end: p + 1, under: rows.slice(p + 1), inside: [], open: true }
}

// A box on a colour of its own, or with a bar down its left, with no sign or edge: by itself at the foot, and
// nothing in it, or by it, that's a choice or a question. (any: whatever it says.)
function bandOf(rows, any = false) {
  const last = rows.length - 1
  for (let e = rows.length; e > Math.max(-1, last - 5); e--) {
    if (e === rows.length ? rows.hollow : rows[e].hollow) return { at: e, end: e, under: rows.slice(e), inside: [] }
    const of = e === rows.length ? null : litBox(rows[e].raw) ? (r) => litBox(r.raw) : BAR.test(rows[e].l) ? (r) => BAR.test(r.l) : null
    if (!of) continue
    let at = e
    while (at > 0 && !rows[at].gap && of(rows[at - 1])) at--
    if (picked(rows, 0, at) || (!any && ((at > 0 && !rows[at].gap) || rows.slice(at, e + 1).some((r) => !r.typed && chooses(r.l))))) return null
    return { at, end: e + 1, under: rows.slice(e + 1), inside: [] }
  }
  return null
}
const BAR = /^\s*[▌▍▎▏]\s/
const chooses = (l) => { const x = l.replace(BAR, ''); return POINTED.test(x) || ROW.test(x) || NUMBERED.test(x) || answers(x) || keys(x) || prompts(x) || letters(x) > 1 || /[?？][\s│┃|]*$/.test(x) }

// ---------- a message in it ----------
// The same text however its box wraps it: without its blanks, its box's own lines, a cursor.
// (Nor what a terminal can drop from an emoji or an accent.)
const bare = (s) => String(s || '').replace(/[\s│┃|>❯›→█▉▊▋▌▍▎▏\u200b-\u200d\ufe0e\ufe0f]/g, '').normalize('NFC')
const SIGN = /^[\s│┃|]*(?:(?:\(\s?o\)|\w{0,12})[>❯›→](?=\s|$))?/i
// What a line can have of a message: all of it, less its box's sign, or less whatever its box puts before each
// further line ("::: ", "… ", "· ").
function partsOf(l) {
  const all = bare(l), out = new Set([bare(l.replace(SIGN, '')), all])
  for (let x = [...all]; x.length && !/[\p{L}\p{N}]/u.test(x[0]);) { x = x.slice(1); out.add(x.join('')) }
  return [...out].filter(Boolean).sort((a, b) => b.length - a.length)
}
const TAIL = 40 // (what shows of a long one is its own by this many characters of its end)
// Where a message that was typed in stands: its first line and its last, all of it, or what shows of a
// long one. Null where it isn't there, or where it can't be told from a list's own answers.
// was: its lines before that, when known.
function placeOf(rows, text, was = null) {
  const all = bare(text)
  if (!all) return null
  const parts = new Map(), of = (i) => { if (!parts.has(i)) parts.set(i, partsOf(rows[i].l)); return parts.get(i) }
  let steps = 0
  // The line it begins on, going up from i with the rest of it to find; or null.
  const top = (i, rest) => {
    if (i < 0 || isEdge(rows[i].l) || ++steps > 4000) return null
    const { l } = rows[i], framed = i > 0 && isEdge(rows[i - 1].l)
    if (!bare(l)) return top(i - 1, rest)
    for (const part of of(i)) {
      if (!rest.endsWith(part)) continue
      const more = rest.slice(0, -part.length), got = all.length - more.length
      if (!more) { if (framed || i === 0 || BOX_LINE.test(l) || /^\s*[│┃▌▍▎▏]/.test(l) || litRow(rows[i].raw) || litBox(rows[i].raw) || all.length >= 12) return i; continue }
      const up = top(i - 1, more)
      if (up != null) return up
      if (got >= TAIL || (framed && got >= 16)) return i
    }
    return null
  }
  for (let j = rows.length - 1; j >= 0; j--) {
    if (!bare(rows[j].l) || isEdge(rows[j].l)) continue
    const i = top(j, all)
    if (i != null) return ((ROW.test(rows[i].l) || NUMBERED.test(rows[i].l)) && answersBy(rows, i, j)) || (i === j && listed(rows, i, text, was)) ? null : { i, j }
  }
  return null
}
// Whether a line is one of a list with it picked, by an arrow or its colour: "❯ 允许一次", "  拒绝" under it. (Not where its
// box was, with names that finish its last word under it.)
function listed(rows, i, text, was) {
  if (!picked(rows, 0, i)) return false
  const word = lastWord(text), by = [rows[i - 1], rows[i + 1]].filter((r) => r && !isEdge(r.l))
  return !(was && word.length > 1 && was.includes(rows[i - 1]?.l.trim()) && by.some((r) => !was.includes(r.l.trim()) && r.l.toLowerCase().includes(word)))
}
const lastWord = (text) => String(text).trim().split(/\s+/).at(-1).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase()
const without = (rows, { i, j }) => [...rows.slice(0, i), { l: SIGN.exec(rows[i].l)[0] || ' ', gap: rows[i].gap, raw: '', typed: true }, ...rows.slice(j + 1)]

// ---------- what it all says ----------
// screen: as read, with its colours or without. mine: a message that was typed in and not sent, which is
// no question of its. Not for an agent whose own box Bridge AI reads (promptsafe.js readsBox: its box
// showing or not says it).
// before: its screen as it was before those words were typed in.
function look(kind, screen, mine, before = null) {
  let rows = rowsOf(screen)
  // (drew: new since then, not one like it that was sent before.)
  const old = before == null ? null : rowsOf(before).map((r) => r.l.trim())
  const at = mine ? placeOf(rows, mine, old) : null, { hollow } = rows, count = (l, x) => l.filter((y) => y === x).length
  const drew = !!at && (!old || rows.slice(at.i, at.j + 1).some((r) => count(rows.map((x) => x.l.trim()), r.l.trim()) > count(old, r.l.trim())))
  if (at) rows = without(rows, at)
  if (drew && old) rows = completed(rows, at.i, mine, new Set(old)) || rows
  rows.hollow = hollow
  const box = boxOf(kind, rows), typed = rows.findIndex((r) => r.typed)
  return { rows, box, at, drew, has: !!at && (!box || typed >= (box.signs ? rows.length - 14 : box.at)) }
}
// The list an agent opens to finish a word as it's typed (a file's name, a command), under its box or over it:
// it wasn't there before (was), it's by the words, and one of its lines has the last of them. Its lines but for
// that list, or null where there's none. Not what has an answer in it, or asks something.
function completed(rows, at, mine, was) {
  const word = lastWord(mine)
  if (word.length < 2) return null
  const news = (i) => rows[i] && !rows[i].typed && !isEdge(rows[i].l) && !was.has(rows[i].l.trim())
  let b = at + 1, top = at
  while (rows[b] && !news(b) && b < at + 8) b++
  let end = b
  while (news(end)) end++
  while (top > 0 && isEdge(rows[top - 1].l)) top--
  const from = top
  while (news(top - 1)) top--
  const lists = [[b, end], [top, from]].filter(([x, y]) => {
    const l = words(rows.slice(x, y))
    return l.some((w) => w.toLowerCase().includes(word)) && !l.some((w) => /[?？][\s│┃|]*$/.test(w) || answers(w) || ROW.test(w))
  })
  return lists.length ? rows.filter((_, i) => !lists.some(([x, y]) => i >= x && i < y)) : null
}
export function asking(kind, screen, mine = null, before = null) {
  const a = adapter(kind)
  const { rows, box } = look(kind, screen, mine, before)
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

// ---------- what may be a question ----------
// One of a shape Bridge AI doesn't know for sure: a menu in another language, one with no number or picked by
// its colour only, buttons in a row, a letter for each answer, a line that ends in (yes/no). It says nothing of
// the agent's state (asking above does), and only holds a message. So it goes by what's live: with no box to be
// seen, the very foot of its screen; with its box up, what's under that, or right over it. Never by what its last
// reply says, a status line, or a list that finishes a word: an agent that only waits for you takes a message.
// What's left in doubt is told by typing it in, with no Enter: only a box shows the words (wentIn below).

// The words an answer begins with, in a few languages.
const ANSWER = /^(?:yes|no|allow|always|approve|accept|deny|reject|decline|cancel|skip|ok(?:ay)?|run|proceed|continue|confirm|trust|don['’]t|never|retry|abort|quit|oui|non|autoriser|refuser|annuler|ja|nein|erlauben|ablehnen|abbrechen|s[ií]|permitir|rechazar|cancelar|n[aã]o|sim|negar|consenti|nega|да|нет|разрешить|отклонить|是|否|允许|允許|拒绝|拒絕|取消|确定|確定|はい|いいえ|許可|拒否|キャンセル|예|아니요|허용|거부|취소)(?![\p{L}\p{N}])/iu
const BUTTON = /\[\s*[^\][\n]{2,24}?\s*\]|[<‹]\s*[^<>‹›\n]{2,24}?\s*[>›]/g
// Two answers or more in a row: "Accept    Reject", "[ Allow ]  [ Deny ]".
function answers(l) {
  const parts = bareRow(l).replace(/[[\]<>‹›]/g, '  ').trim().split(/\s{2,}/)
  return parts.length > 1 && parts.filter((w) => ANSWER.test(w)).length > 1
}
const question = (r) => !!r && /[?？][\s│┃|]*$/.test(r.l)
// What an agent says under its box of itself: its keys, model, folder, how full it is.
const STATUS = /^[\s│┃|]*[/?]|~\/|\d\s?%|[·•|]|\b(?:shortcuts?|commands?|help|tokens?|context|ctrl|shift|tab|esc|model|mode|sandbox|branch|main|master)\b|^\s*[\w.]+(?:-[\w.]+)*-\d[\w.-]*\s*$/i
const KEYED = /(?:(?:↑|↓|←|→|⇆|⇅|↕|↔|⏎|↵|\b(?:enter|return|esc|escape|tab|space|arrows?|up|down|[a-z]))[\s/|,+]*)+[:\s]\s*(?:to\s+)?(select|confirm|choose|approve|accept|allow|submit|pick|deny|reject|decline|cancel|navigate|move|toggle|skip)\b/gi
const TAKES = /^(?:select|confirm|choose|approve|accept|allow|submit|pick)$/i
// Keys to answer with, and little else: "↑/↓ navigate • enter select • esc cancel".
function keys(l) {
  const all = [...l.matchAll(KEYED)]
  return all.length > 1 && all.some((m) => TAKES.test(m[1])) && l.replace(KEYED, '').replace(/[^\p{L}\p{N}]/gu, '').length <= 14
}
// A letter for each answer, its first: "[a]llow  [d]eny", "(Y)es (N)o", "[A] Allow  [D] Deny". (Not a list's
// own boxes, "[x] Done", nor its letters, "(a) keep it".)
const LETTER = /[[(]([a-wyz])[\])](?=\p{L}|\s\1)\s?(\p{L}{2,})/giu
const letters = (l) => { const all = [...l.matchAll(LETTER)]; return l.replace(LETTER, '').replace(/[^\p{L}\p{N}]/gu, '').length <= 14 ? new Set(all.map((m) => m[1].toLowerCase())).size : 0 }
const lettered = (rows) => rows.some((r, i) => letters(r.l) > 1 || (i > 0 && letters(r.l) && letters(rows[i - 1].l)))
// Buttons in a row, and nothing else on it: "[ Allow ]  [ Deny ]", "<Yes>  <No>". What's in them are answers,
// or one of them is picked, or they're right under what's asked; else it's a status line: "[model] [main] [12%]".
const buttons = (r, over = null) => (r.l.match(BUTTON) || []).length > 1 && !/[\p{L}\p{N}]/u.test(r.l.replace(BUTTON, '')) && (answers(r.l) || question(over) || (lit(r.raw).length === 1 && !litRow(r.raw)))
// A line that ends in what to type: "(yes/no)", "Ok to proceed? (y)", "[o/N]:", "（是/否）".
const ENDS = /[?？:：]?\s*[[(（]([^\])）\n]{1,28})[\])）]\s*[?？:：>]*\s*[█▉▊▋▌▍▎▏_]?\s*$/
const SAYS = /^(?:y|yes|n|no|o|oui|non|j|ja|nein|s|si|sí|sim|não|d|da|t|tak|nie|a|always|all|never|q|quit|是|否|不|是的|好|はい|いいえ|예|네|아니요|아니오)$/i
const prompts = (l) => { const m = ENDS.exec(l); return !!m && m[1].split(/[/|,]/).every((w) => SAYS.test(w.trim())) && (/[/|,]/.test(m[1]) || /[?？:：]\s*[[(（][^\])）]*[\])）]/.test(l)) }
// One that waits for a line, or a key, on the line it asks on: "Overwrite 12 files? ", "Press any key to continue".
const awaits = (l) => /\p{L}.*[?？:：]\s*[█▉▊▋▌▍▎▏_]?\s*$/u.test(l) || /\b(?:press|hit) (?:any|a) key\b/i.test(l)
// Each character of a line with how it's drawn: on a colour of its own or in reverse (lit), and faint.
function drawn(raw) {
  let lit = false, faint = false
  const out = []
  // eslint-disable-next-line no-control-regex
  for (const m of String(raw || '').slice(0, 40 * LONG).matchAll(/\x1b\[([\d;]*)m|\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*(?:\x07|\x1b\\)|([^\x1b])/gu)) {
    if (m[2] !== undefined) { out.push({ ch: m[2], lit, faint }); continue }
    if (m[1] === undefined) continue
    const p = m[1] === '' ? [0] : m[1].split(';').map(Number)
    for (let i = 0; i < p.length; i++) {
      const n = p[i]
      if (n === 38 || n === 48) {
        if (n === 48) lit = true
        else if (p[i + 1] === 5) faint = p[i + 2] >= 240 && p[i + 2] <= 250
        i += p[i + 1] === 5 ? 2 : p[i + 1] === 2 ? 4 : 0
      } else if (n === 0) lit = faint = false
      else if (n === 27 || n === 49) lit = false
      else if (n === 7 || (n >= 40 && n <= 47) || (n >= 100 && n <= 107)) lit = true
      else if (n === 2 || n === 90) faint = true
      else if (n === 22 || n === 39 || (n >= 30 && n <= 37) || (n >= 91 && n <= 97)) faint = false
    }
  }
  return out
}
const wordy = (s) => (s.match(/[\p{L}\p{N}]/gu) || []).length > 1
// What's drawn on a colour of its own, or in reverse, on a line: each run of it with words in it.
const lit = (raw) => { const out = []; let run = ''; for (const c of [...(/\x1b/.test(raw || '') ? drawn(raw) : []), { lit: false }]) { if (c.lit) run += c.ch; else { if (wordy(run)) out.push(run.trim()); run = '' } } return out } // eslint-disable-line no-control-regex
// All of it so.
const litRow = (raw) => { const on = lit(raw); return on.length === 1 && on[0].length >= bareRow(plain(raw)).trim().replace(/^[^\p{L}\p{N}]+/u, '').length }
// A box on a colour of its own, as wide as one is: past what's in it too.
const litBox = (raw) => { const c = /\x1b/.test(raw || '') ? drawn(raw) : []; return c.length >= 24 && c.filter((x) => x.lit).length >= c.length - 2 } // eslint-disable-line no-control-regex
// A line that takes typing, by how it's drawn: its words faint (what to type there), or a cursor on it.
function typesHere(raw) {
  const c = drawn(raw).filter((x) => x.ch.trim() || x.lit), at = c.findIndex((x) => /[❯›>▶▸◉➜●]/.test(x.ch))
  const rest = c.slice(at + 1)
  return rest.filter((x) => x.lit).length === 1 || (rest.some((x) => /\p{L}/u.test(x.ch)) && rest.every((x) => x.faint || x.lit))
}
const bareRow = (l) => l.replace(/[│┃|]/g, ' ')
const indent = (l) => /^\s*/.exec(bareRow(l))[0].length
const short = (r) => bareRow(r.l).trim().length <= 60
// A list with one picked, by an arrow before it or its colour, and others by it at the same place, no colour on
// them: two at least, or one, right under what's asked or both of them answers. (A line that takes typing with a status line under it isn't.)
const POINTED = /^[\s│┃|]*[❯›>▶▸◉➜●]\s+(?=\S)/
// from: only one that begins there or further down. At the foot of what's there: what a reply shows is further up.
function picked(rows, from = 0, only = null) {
  const beside = (k, col) => rows[k] && short(rows[k]) && !isEdge(rows[k].l) && !POINTED.test(rows[k].l) && !litRow(rows[k].raw) && !STATUS.test(rows[k].l) && !keys(rows[k].l) && Math.abs(indent(rows[k].l.replace(/^([\s│┃|]*)[○◯◇]/, '$1 ')) - col) <= 1
  return rows.some((r, i) => {
    if (i < from || (only != null && i !== only) || !short(r) || isEdge(r.l) || r.typed) return false
    const m = POINTED.exec(r.l), byColour = !m && litRow(r.raw)
    if (!byColour && (!m || typesHere(r.raw))) return false
    const col = byColour ? indent(r.l) : m[0].length
    let a = i, b = i
    while (a > from && !rows[a].gap && beside(a - 1, col)) a--
    while (rows[b + 1] && !rows[b + 1].gap && beside(b + 1, col)) b++
    const others = b - a
    if (!others || rows.slice(b + 1).filter((x) => !isEdge(x.l) && !keys(x.l) && !STATUS.test(x.l)).length > 2) return false
    return others > 1 || [a - 1, a - 2].some((k) => question(rows[k])) || rows.slice(a, b + 1).every((x) => ANSWER.test(bareRow(x.l).replace(/^[\s❯›>▶▸◉➜●○◯◇]+/, '')))
  })
}
// The same in a row, under what it asks: " Allow   Deny ", one of them lit.
const inRow = (rows) => rows.some((r, i) => {
  const on = lit(r.raw), all = bareRow(r.l).trim().split(/\s{2,}/)
  return on.length === 1 && all.length > 1 && all.length < 5 && all.every((w) => w.length <= 28 && !STATUS.test(w)) && all.some((w) => w === on[0]) && rows.slice(Math.max(0, i - 6), i).some(question)
})
// Answers by number, none of them picked: "1. Allow", "2. Deny", at the very foot, under what's asked.
function counted(rows) {
  const n = rows.map((r) => (short(r) ? Number(/^[\s│┃|]*[[(]?(\d)[.)\]:：、]\s*\S/.exec(r.l)?.[1]) || 0 : 0))
  const end = n.findLastIndex(Boolean)
  if (end < 1 || rows.length - 1 - end > 1 || n[end] !== n[end - 1] + 1) return false
  let a = end
  while (a > 0 && n[a - 1] === n[a] - 1) a--
  return [a - 1, a - 2].some((k) => question(rows[k])) || rows.slice(a, end + 1).filter((r) => ANSWER.test(r.l.replace(/^[\s│┃|]*[[(]?\d[.)\]:：、]\s*/, ''))).length > 1
}
// Keys to answer with, and what they pick right over them: answers in a row, or a list.
const keyed = (rows) => rows.some((r, i) => keys(r.l) && (rows.slice(Math.max(0, i - 3), i).some((x) => answers(x.l)) || picked(rows.slice(Math.max(0, i - 8), i))))

// mine: words of a message in its box, typed in or left there, which ask nothing. before: its screen before they
// were typed in. pastes: what's typed next goes in as one paste, which no menu takes for its keys: then what's over
// its box, which its reply can have too, is told by typing it in.
export function mayAsk(kind, screen, mine = null, { before = null, pastes = false } = {}) {
  const { rows, box, has } = look(kind, screen, mine, before)
  const says = (at) => lettered(at) || at.some((r, i) => buttons(r, at[i - 1]))
  if (!box) {
    const foot = rows.slice(-14), last = foot.at(-1)
    return keyed(rows) || foot.slice(-3).some((r) => keys(r.l)) || says(foot.slice(-6)) || (!!last && !last.typed && (prompts(last.l) || awaits(last.l))) || counted(foot) || picked(foot) || inRow(foot.slice(-8))
  }
  if (box.signs || adapter(kind).drawn?.test(words(rows.slice(-4)).join('\n'))) return false
  const over = rows.slice(Math.max(0, box.at - 24), box.at).slice(0, box.open ? undefined : -1)
  // (What came up over it as they were typed in: what was there before is its reply's.)
  if (has && before != null) {
    const was = new Set(rowsOf(before).map((r) => r.l.trim())), news = over.slice(-10).filter((r) => !was.has(r.l.trim()))
    return news.length > 0 && (news.some((r) => keys(r.l)) || lettered(news))
  }
  const under = box.under
  if (lettered(under) || under.some((r) => buttons(r)) || keyed(under)) return true
  // (An arrow with an answer after it, others under it: what looks like a box is its list.)
  if (box.open && !has && picked(rows, box.at)) return true
  // (A yes or no typed on the line under what it asks, as asking has it. Or under a line that only looks like a box.)
  if (box.open && ((/:\s*$/.test(rows[box.at - 1]?.l || '') && prompts(rows[box.at - 1].l)) || (under.length && prompts(under.at(-1).l)))) return true
  if (pastes) return false
  return keyed(over.slice(-6)) || lettered(over.slice(-4))
}

// ---------- whether what was typed went in ----------
// after: its screen once a message was typed in, before: as it was. true: it shows in its box, in words or as what
// a long one is folded into ("[Pasted text #1 +12 lines]"); null: a line like none of those is in it, for a long one;
// false: nothing is, as with a menu that has the keys, whatever it looks like and whatever language it's in, its box
// still up or not. With no box known, what shows of it anywhere is it.
export function wentIn(kind, before, after, text) {
  const a = look(kind, after, text, before), b = look(kind, before, null)
  const all = bare(text), now = rowsOf(after), old = rowsOf(before).map((r) => r.l.trim())
  const inBox = ({ rows, box }) => (!box ? [] : box.signs ? rows.slice(-14) : rows.slice(box.at, box.end))
  // (drew: a line of it that was there before says nothing, a choice of a list, or one you sent before.)
  const { drew } = a
  if (a.has && a.box && drew) return true
  // (Only a long one is folded, or one with lines or a file in it.)
  const folds = all.length >= 60 || /[\n\\/]|\.\w/.test(text), isFold = (r) => folds && folded(r.l)
  // What of it shows between two edges at the foot, or on one colour, and nothing else there: some of its lines, or
  // what's in it folded, as a box with no sign of its own has it.
  const j = now.findLastIndex((r) => isEdge(r.l)), i = j < now.length - 8 ? -1 : edgeOver(now, j), band = bandOf(now, true)
  if ([i >= 0 && j - i > 1 ? now.slice(i + 1, j) : [], band ? now.slice(band.at, band.end) : []].some((part) => {
    const l = part.filter((r) => !blank(r.l)), of = (r) => partsOf(r.l).find((x) => all.includes(x)) || ''
    return l.length && l.every((r) => isFold(r) || of(r)) && (l.some(isFold) || l.map(of).join('').length >= Math.min(12, all.length)) && l.some((r) => !old.includes(r.l.trim()))
  })) return true
  const was = new Set(inBox(b).map((r) => still(r.l)))
  if (a.box) {
    const news = inBox(a).filter((r) => !was.has(still(r.l)))
    if (!news.length) return false
    if (folds && news.some((r) => FOLD.test(r.l))) return true
    // (Some of its lines, of those that show.)
    const got = news.map((r) => partsOf(r.l).find((x) => x.length >= 6 && all.includes(x))?.length || 0).reduce((x, y) => x + y, 0)
    if (got >= Math.min(12, all.length)) return true
    // (A long one as a line in the same box that Bridge AI doesn't know for one. Not a list that has its place.)
    const line = (x) => !!x && !x.open && !x.signs && !x.inside.length
    return all.length >= 200 && line(a.box) && line(b.box) && a.box.under.length === b.box.under.length ? null : false
  }
  // (Its box gone since: what has its place isn't one that shows the words.)
  if (b.box) return !!drew && all.length >= 12
  return !!drew || now.slice(-14).some((r) => isFold(r) && !plain(before).includes(r.l.trim()))
}
// (A clock or a spinner going round isn't something drawn.)
const still = (s) => says(s).replace(/[\d\u2800-\u28ff◐◓◑◒✢✳✶✻✽·*]/g, '')
// Two screens that say the same, but for those.
export const sameStill = (a, b) => !!still(a) && still(a) === still(b)

// Its message box, and nothing asked under it: what's typed is a message. For Antigravity CLI, whose
// questions are read as its card is (promptUp).
export const boxFree = (kind, screen) => { const { box } = look(kind, screen); return !!box && !box.open && !asks(words(box.under)) && !promptUp(screen) }
// What's the agent's own at the foot of its screen: what's under its box, or all of it.
// (Not with a message of yours in its box: what's under that is a list for its words.)
export const footOf = (kind, screen, mine = null) => { const { rows, box, has } = look(kind, screen, mine); return has ? '' : words(box ? box.under : rows.slice(-14)).join('\n') }
// Whether a message that was typed in and not sent is still in its box: true, false (its box is there
// without it), or null (no box to be seen).
export const boxHas = (kind, screen, text) => { const { box, has } = look(kind, screen, text); return !box ? null : has }
