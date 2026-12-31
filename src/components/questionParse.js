// Reads a blocked agent's screen into a question: tabs, title, options, review. Used by Question.jsx,
// and by the server for notifications (server/notify.js), so both read a question the same way.
import { hasUnseen } from '../../shared/unseen.js'
// eslint-disable-next-line no-control-regex
const strip = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r/g, '')
const RULE = /^\s*[─━]{8,}\s*$/
const EDGE = /^\s*([─━╌┄┈═]{8,}\s*|[╭┌].*)$/ // where a menu's box or panel starts
const OPTION = /^\s*(?:[❯›>]\s*)?(\d+)\.\s+(.*)$/
// A menu without numbers ("❯ No, exit" over "  Yes, I trust this folder"), answered with the
// arrows: the row with the pointer, the rows level with its text, and the hint under them.
const POINTER = /^(\s*)[❯›]\s+(\S.*)$/
const HINT = /Enter to (confirm|select)|Esc to (cancel|go back|exit)|to navigate/i
const DASH = /^\s*[╌┄┈]{8,}\s*$/
// What a menu is about: what's drawn above its question in the panel it starts in, from the
// panel's top rule down. A permission prompt's command ("Bash command" and what it'd run), the
// file it'd write or the edit it'd make (between dashed rules, with line numbers), as on the
// screen, so you needn't open the terminal to see what you're saying yes to. The question itself
// and blank lines at either end left out; up to MAX_CONTEXT lines from the bottom. null when
// there's nothing above the question.
const MAX_CONTEXT = 400
function contextOf(lines, start) {
  let top = -1
  for (let i = start - 1; i >= Math.max(0, start - MAX_CONTEXT); i--) if (RULE.test(lines[i]) || /^\s*[╭┌]/.test(lines[i])) { top = i; break }
  if (top < 0) return null
  const out = lines.slice(top + 1, start).map((l) => (DASH.test(l) ? '' : l.replace(/^(\s*)[│┃]\s?/, '$1').replace(/\s*[│┃]\s*$/, '').replace(/\s+$/, '')))
  // The question ("Do you want to create plan.md?"): the card shows it as its title.
  for (let i = out.length - 1; i >= 0 && i >= out.length - 4; i--) if (/\?\s*$/.test(out[i])) { out.splice(i); break }
  while (out.length && !out[0].trim()) out.shift()
  while (out.length && !out.at(-1).trim()) out.pop()
  if (!out.length) return null
  // Common indent off, so the text sits at the left of the card.
  const pad = Math.min(...out.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length))
  return out.map((l) => l.slice(pad)).join('\n')
}

// A panel's own rule (Claude Code's): at the line's start and across it. What's in the panel is
// indented, so a rule a command prints or holds isn't one.
const PANEL = /^[─━]{20,}\s*$/
// Every line of a menu's question, as it's drawn above its answers. It tells one question from another
// (markOf): two that end alike are never taken for each other. From its own first line, so what moves in
// the chat over it (a clock, a spinner) isn't part of it: under its panel's rule, at Codex's "Would you
// like to" (codexTop), or where Antigravity CLI's own prompt starts (from: agyAbout). All that was read
// where that can't be told (one longer than what's read).
function aboveOf(lines, start, from = null) {
  let top = from ?? codexTop(lines, start)
  if (top < 0) for (let i = start - 1; i >= 0; i--) if (PANEL.test(lines[i])) { top = i + 1; break }
  return lines.slice(Math.max(0, top), start).map((l) => l.replace(/\s+$/, ''))
}
// Whether where it starts is among the lines read (60): a line at the screen's edge is over it (the
// chat's, or its panel's rule; a question's own lines are indented). Fewer lines than are read doesn't
// say so: an agent in full screen has only its rows to read.
const startsIn = (lines, start) => lines.slice(0, start).some((l) => /^[^\s│┃]/.test(l))

// All of what a numbered menu asks about, as it shows it: { text, all, codex, bare }. all: it's certain nothing of
// it is missing, so a small view (the inbox, a notification) can take a Yes under it (server/notify.js
// question); else it's answered where it shows, in the agent's own view. codex: it's Codex's. null where
// it can't be told from what's over it. Certain:
//   Claude Code's (its pointer is ❯): from its panel's own rule down to the question;
//   Codex's (›): under its own words ("Would you like to run the following command?"), said once,
//     with the chat's own lines over them (at the screen's edge; all of a question's are indented),
//     so they aren't words in a longer command whose start is out of sight;
//   and never one whose command isn't among it (bareOf), one the agent itself cut (cutBy), nor, for a small view, one with a "…" of any kind in it
//     or with characters that don't show as they are (shared/unseen.js).
const CODEX_ASK = /^\s{0,2}Would you like to\b/
function codexTop(lines, start) {
  const said = []
  for (let i = 0; i < start; i++) if (CODEX_ASK.test(lines[i])) said.push(i)
  return said.length === 1 && lines.slice(start).some((l) => /^\s*›\s+\d+\.\s/.test(l)) && lines.slice(0, said[0]).some((l) => /^\S/.test(l)) ? said[0] : -1
}
// A line an agent put where it left some out: "… +12 lines", "(+12 lines)", "[… 41 lines] ctrl + a view
// all", "... (press ctrl+o for all)", or one that ends in "…". (A "…" within a line is as often the
// text's own: 'Loading…'; so is a "..." at its end: go test ./..., Python's def f(): ...)
const CUT = /…\s*$|(?:…|\.{3})\s*\+?\s*[[(]?\d+\s+(?:more\s+)?(?:lines?|rows?|char)|[[(]\s*\+?\s*\d+\s+(?:lines?|rows?|characters?)\b|\b\d+\s+(?:more|other|hidden)\s+(?:lines?|rows?|characters?)\b|\b\d+\s+(?:lines?|rows?|characters?)\s+(?:omitted|hidden|truncated|not shown|left out)\b|\bctrl\s*\+\s*\w+\s+(?:(?:to\s+)?(?:view|see|show|expand|open)|for)\b|[[(]truncated|truncated[\])]/i
const cutBy = (text) => CUT.test(text)
// Claude Code's prompt for a command has it right under its heading, and under it, dimmed, what the agent
// says it's for. Nothing there but dimmed words, or one line alone with more than the one blank line over
// it: the command itself isn't on the screen (it was read as it was being drawn, or there's no more to it
// than blanks), so what is there doesn't say what it would run (bare). (A command can begin with an empty
// line of its own: it's there, over what it's for.) rows: the panel's, as drawn.
const COMMAND = /^\s*(?:Bash|PowerShell) command\b/
function dimmed(row) {
  let dim = false, any = false
  // eslint-disable-next-line no-control-regex
  for (const [, sgr, ch] of row.matchAll(/\x1b\[([0-9;]*)m|\x1b\[[0-9;?]*[A-Za-z]|(\S)/g)) {
    if (sgr !== undefined) {
      const n = (sgr || '0').split(';').map(Number)
      for (let i = 0; i < n.length; i++) { if (n[i] === 38 || n[i] === 48) i += n[i + 1] === 5 ? 2 : 4; else if (n[i] === 0 || n[i] === 22) dim = false; else if (n[i] === 2) dim = true }
    } else if (ch) { any = true; if (!dim) return false }
  }
  return any
}
function bareOf(lines, rows) {
  const at = lines.findIndex((l) => l.trim())
  if (at < 0 || !COMMAND.test(lines[at])) return false
  const under = lines.slice(at + 1)
  if (/\?\s*$/.test(blankEnds(under).at(-1) || '')) under.splice(under.findLastIndex((l) => l.trim()))
  const said = under.flatMap((l, i) => (l.trim() ? [i] : []))
  return (said.length < 2 && !(said[0] <= 1)) || said.every((i) => dimmed(rows[at + 1 + i]))
}
export const leftOut = (text) => /…/.test(text) || cutBy(text)
function wholeOf(lines, start, raw) {
  let top = -1
  const codex = lines.slice(start).some((l) => /^\s*›\s+\d+\.\s/.test(l))
  if (codex) {
    top = codexTop(lines, start)
    if (top < 0 || !/\?\s*$/.test(lines[top])) return null
  } else {
    for (let i = start - 1; i >= 0; i--) if (PANEL.test(lines[i])) { top = i; break }
    if (top < 0) return null
  }
  let own = blankEnds(lines.slice(top + 1, start).map((l) => (DASH.test(l) ? '' : l.replace(/\s+$/, ''))))
  const bare = !codex && bareOf(lines.slice(top + 1, start), raw.slice(top + 1, start))
  const all = !bare && !own.some((l) => leftOut(l) || hasUnseen(l))
  // The question itself, and "Bash command" at its head, are said over it.
  if (/\?$/.test(own.at(-1) || '')) own = blankEnds(own.slice(0, -1))
  if (/^\s*Bash command$/.test(own[0] || '')) own = blankEnds(own.slice(1))
  if (!own.length) return null
  const pad = Math.min(...own.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length))
  return { text: own.map((l) => l.slice(pad)).join('\n'), all, codex, ...(bare ? { bare } : {}) }
}

function arrowMenu(lines) {
  let c = -1
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 40); i--) if (POINTER.test(lines[i])) { c = i; break }
  if (c < 0) return null
  const col = lines[c].length - POINTER.exec(lines[c])[2].length
  const lead = (l) => l.length - l.trimStart().length
  const inMenu = (i) => i === c || (lines[i].trim() && !HINT.test(lines[i]) && lead(lines[i]) >= col)
  let start = c
  while (start > 0 && inMenu(start - 1)) start--
  let end = c
  while (end + 1 < lines.length && inMenu(end + 1)) end++
  const options = []
  for (let i = start; i <= end; i++) {
    const p = POINTER.exec(lines[i])
    if (p && i === c) options.push({ n: null, i: options.length, label: p[2].trim(), desc: '', checked: null, selected: true })
    else if (lead(lines[i]) === col) options.push({ n: null, i: options.length, label: lines[i].trim(), desc: '', checked: null, selected: false })
    else if (options.length) { const last = options.at(-1); last.desc = last.desc ? `${last.desc} ${lines[i].trim()}` : lines[i].trim() }
    else start = i + 1 // indented text above the first option is the question's, not the menu's
  }
  // Two or more answers, and the hint under them ("Enter to confirm · Esc to cancel"), so an input
  // box ("› Ask Codex") or a quote in the chat is never taken for one.
  const below = lines.slice(end + 1, end + 4).find((l) => l.trim())
  if (options.length < 2 || !below || !HINT.test(below)) return null
  const ask = []
  for (let i = start - 1; i >= Math.max(0, start - 12) && !EDGE.test(lines[i]); i--) { const l = lines[i].replace(/[│┃]/g, '').trim(); if (l) ask.unshift(l) }
  const above = aboveOf(lines, start)
  return { start, q: { kind: 'menu', arrows: true, at: options.findIndex((o) => o.selected), tabs: [], title: '', ask, above, ...(above.some(cutBy) || !startsIn(lines, start) ? { cut: true } : {}), context: contextOf(lines, start), multi: false, options, other: null, chat: null } }
}

// A keyboard-shortcut approval banner (e.g. Antigravity's subagent "ctrl+k approve · alt+j next"
// or an explicit "(y/n)" / "[Y/n]" prompt): turns terminal shortcuts into tappable options on
// desktop and mobile where physical modifier keys aren't available.
function shortcutPrompt(lines) {
  let hit = -1
  let options = []
  const add = (key, badge, label, selected = false) => {
    if (options.some((o) => o.key === key)) return
    options.push({ n: key, key, badge, i: options.length, label, desc: '', checked: null, selected })
  }
  // Walk back from the last non-empty row (a short prompt in a tall terminal ends with blank rows).
  let end = lines.length - 1
  while (end >= 0 && !lines[end].trim()) end--
  for (let i = end; i >= Math.max(0, end - 14); i--) {
    const l = lines[i]
    if (!l.trim()) continue
    const hasCtrlK = /\b(?:ctrl\+k|\^k|⌃k)\b/i.test(l) && /\b(?:approve|allow|confirm|accept)\b/i.test(l)
    const hasAltJ = /\b(?:alt\+j|⌥j)\b/i.test(l) && /\b(?:jump|approve|review|next|subagent|pending)\b/i.test(l)
    if (hasCtrlK || hasAltJ) {
      hit = i
      if (hasCtrlK) add('ctrl+k', '⌃K', 'Approve', true)
      if (hasAltJ) add('alt+j', '⌥J', 'Next approval', !hasCtrlK)
      if (/\btab\b[^\n]{0,20}\bamend\b/i.test(l)) add('tab', 'Tab', 'Amend')
      if (/\besc\b[^\n]{0,20}\b(?:cancel|deny|reject|dismiss)\b/i.test(l)) add('esc', 'Esc', 'Cancel')
      break
    }
    if (/(?:\(y\/n\)|\[y\/n\])/i.test(l) && /\?/.test(l)) {
      hit = i
      add('y', 'Y', 'Yes', true)
      add('n', 'N', 'No')
      break
    }
  }
  if (hit < 0 || !options.length) return null
  const ask = []
  for (let i = hit - 1; i >= Math.max(0, hit - 10) && !EDGE.test(lines[i]); i--) {
    const clean = lines[i].replace(/[│┃]/g, '').trim()
    if (clean) ask.unshift(clean)
  }
  if (!ask.length) {
    const cleanHit = lines[hit].replace(/[│┃]/g, '').trim()
    if (cleanHit) ask.push(cleanHit)
  }
  const rawCtx = contextOf(lines, hit)
  const titleLine = ask.at(-1) || ''
  const context = rawCtx && rawCtx.trim() !== titleLine ? rawCtx : null
  // line: its own, with the (y/n) on it. over: every line over that, where a yes or no is asked.
  const typed = options.some((o) => o.key === 'y')
  const over = typed ? { over: blankEnds(lines.slice(0, hit).map((l) => (EDGE.test(l) ? '' : l.trimEnd()))) } : {}
  // (Its agent may still be at work over it, a clock ticking: what's right above it, no more.)
  return { kind: 'menu', shortcuts: true, line: typed ? lines[hit].replace(/[│┃]/g, '').trim() : ask.at(-1) || '', ...over, tabs: [], title: '', ask, above: ask, context, multi: false, options, other: null, chat: null }
}

// Antigravity CLI's permission prompts ("Run this command?", "Do you want to proceed?", "Accept this
// file edit?", "Allow access to this file?", "Allow access to this URL?", "Allow read access to this
// path?", "Grant requested permission?"): numbered answers at the foot of its screen, where its
// input box was (antigravity.google/docs/cli/modes, /sandbox; its issues 189, 558, 1492, 1511, 2557,
// 2573), often with "↑/↓ Navigate · tab Amend" under them. Read as:
//   what it's about, from its own prompt only, never from the conversation over it: the command
//     under its "Requesting permission for:", the box under its own rule ("File access", then
//     "Write: …", "Reason: …"), the file under "Edit <file>", or a tool's name alone on its line.
//     Its own lines start at the line's start; its replies are indented, so a reply can't pass for
//     one. Certain only where that's found once: else, and where a menu like it has the input box
//     under it (words on the screen, not a prompt), nothing is answered from here (terminal: Open
//     in Terminal to answer);
//   approve, its plain Yes (never an "always" one); deny, its plain No; no one-tap "always allow":
//     a rule it would keep, for a prefix, an interpreter, a tool or files outside the workspace,
//     reaches past its sandbox for the rest of the conversation or for good, so it's chosen in its
//     terminal, where its words show;
//   amend, where it says so: with that No highlighted, Tab, what to do instead and Enter turn it
//     down and tell the agent so.
const AMEND = /\btab\s+Amend\b/i
const AGY_ASK = /^(?:Run this command|Accept this file edit|Allow creation of this file|Allow access to this (?:file|URL)|Allow read access to this path|Allow calling this tool|Grant requested permission)\?$/i
const AGY_WORDS = /\bin this conversation\b|\(Persist to settings\.json\)|\balways allow non-workspace access\b|^Yes, run command$|^No, cancel$/i
const ALWAYS = /\balways\b|\bpersist\b|settings\.json|non-workspace|\bgrant\b.*\bfor\b/i
function rolesOf(options) {
  const yes = options.find((o) => /^yes\b/i.test(o.label) && !ALWAYS.test(`${o.label} ${o.desc || ''}`))
  const no = options.find((o) => /^no\b/i.test(o.label) && !ALWAYS.test(`${o.label} ${o.desc || ''}`))
  return { approve: yes?.n || null, deny: no?.n || null }
}
// A question is read from the last 60 lines of an agent's screen. Antigravity CLI's own prompt has no edge
// to go by over a command's lines, and a command can have a line in it that looks like another prompt's
// start: with those 60 lines full, more of it may be over them, so nothing in them is certain. The
// computer that has the screen looks further back then (server/askread.js), and gives fewer than 60 only
// when no other start is over them.
export const ASK_ROWS = 60
const AGY_HEAD = /^Requesting permission for:?\s*$/
const AGY_EDIT = /^(?:Edit|Create|Write|Overwrite) \S/
const AGY_BOX = /^[─━]{20,}\s*$/
const AGY_FIELD = /^\s*(?:Read|Write|Create|Edit|Delete|Path|URL|Tool|Server|Command):\s*\S/
const AGY_RUN = /^Run this command\?/i
// Where a prompt of its could start in these lines. A command's always starts at its "Requesting
// permission for:"; any other's there too, at an edit's first line, or at a box with what it's for in it.
function agyStarts(lines, command) {
  const at = []
  for (let i = 0; i < lines.length; i++) {
    if (AGY_HEAD.test(lines[i]) || (!command && AGY_EDIT.test(lines[i]))) at.push(i)
    else if (!command && AGY_BOX.test(lines[i])) {
      let k = i + 1
      while (k < lines.length && !lines[k].trim()) k++
      if (k < lines.length && AGY_FIELD.test(lines[k])) at.push(i)
    }
  }
  return at
}
// read: those last lines; all: every line its terminal still has (whole: back to its very first, which a
// full screen never says); q: what
// was read from the last ones. The lines to read its question from.
export function agyRead(read, all, whole, q) {
  const rows = String(read || '').split(/\r?\n/), every = String(all || '').split(/\r?\n/)
  if (whole && rows.length < ASK_ROWS && every.length <= rows.length) return read
  const kept = rows.slice(-(ASK_ROWS - 1))
  const starts = (ls) => agyStarts(ls.map(strip), AGY_RUN.test(q?.ask?.at(-1) || '')).length
  if (whole && starts(every) === starts(kept)) return kept.join('\r\n')
  return [...Array(Math.max(0, ASK_ROWS - rows.length)).fill(''), ...rows].join('\r\n')
}
const blankEnds = (ls) => { let a = 0, b = ls.length; while (a < b && !ls[a].trim()) a++; while (b > a && !ls[b - 1].trim()) b--; return ls.slice(a, b) }
const atStart = (l) => /^\S/.test(l)
// What its prompt is about, and whether it's certain (see above). lines: the screen's; at: its
// question's line. from: the prompt's own first line, where that's certain too (a command's is always
// its "Requesting permission for:").
function agyAbout(lines, at) {
  const unsure = () => ({ text: blankEnds(lines.slice(Math.max(0, at - 12), at)).join('\n'), certain: false, from: null })
  // (As many lines as are read: more of it may be over them. ASK_ROWS.)
  if (lines.length >= ASK_ROWS) return unsure()
  const over = lines.slice(0, at)
  const run = AGY_RUN.test(lines[at])
  const only = agyStarts(over, run).length === 1
  const heads = over.flatMap((l, i) => (AGY_HEAD.test(l) ? [i] : []))
  if (heads.length) {
    const body = blankEnds(over.slice(heads.at(-1) + 1))
    const certain = only && body.length > 0
    return { text: body.join('\n'), certain, from: certain ? heads[0] : null }
  }
  // (A command always has that line. With none in what's read, its start is out of sight, whatever a line
  // of its own looks like: shown, and never as certain.)
  if (run) return unsure()
  // A file edit's: "Edit src/date.js" and its changes under it.
  const edit = over.findIndex((l) => AGY_EDIT.test(l))
  if (edit >= 0 && only) return { text: blankEnds(lines.slice(edit, at)).filter((l) => !/shift\+tab to/i.test(l)).join('\n'), certain: true, from: edit }
  for (let i = at - 1; i >= Math.max(0, at - 40); i--) {
    // Its own box: a rule across the line, its title over it.
    if (AGY_BOX.test(lines[i])) {
      const body = blankEnds(lines.slice(i + 1, at)).filter((l) => !/shift\+tab to/i.test(l))
      const certain = only && body.some((l) => AGY_FIELD.test(l))
      return { text: body.map((l) => l.trim()).join('\n'), certain, from: certain ? i : null }
    }
  }
  if (edit >= 0) return unsure()
  // A tool's name alone on its line just over the question ("tool:search_web", "github/create_issue",
  // "search_threads (server: gmail)").
  let k = at - 1
  while (k >= 0 && !lines[k].trim()) k--
  if (k >= 0 && atStart(lines[k]) && /^(?:tool:\S+|mcp\([^)\s]+\)|[\w.-]+\/[\w.-]+|[\w.-]+ \(server: [\w.-]+\))\s*$/.test(lines[k]) && (k === 0 || !lines[k - 1].trim())) return { text: lines[k].trim(), certain: true, from: k }
  return unsure()
}

// Whether a question is up at the foot of the screen (Antigravity CLI's prompts, its own questions):
// one parsed as a card, with no input box under its answers (a box under them: words on the screen).
export function promptUp(ansi) {
  const q = parseScreen(ansi)
  if (q?.write) return true
  if (!q?.options?.length) return false
  const lines = String(ansi || '').split('\n').map(strip)
  let last = -1
  for (let i = 0; i < lines.length; i++) if (OPTION.test(lines[i])) last = i
  return last >= 0 && !lines.slice(last + 1).some((l) => RULE.test(l))
}

// Whether the foot of the screen is only an agent's idle input box: its box, its hints, and nothing
// asking (no question, nothing to approve or reject) over them. For Antigravity CLI's "blocked:
// Approve plan" with nothing to approve (its issue 1765: the turn over, its box back), and only that.
export function idleFoot(ansi) {
  const lines = String(ansi || '').split('\n').map(strip).filter((l) => l.trim()).slice(-8)
  const foot = lines.join('\n')
  if (parseScreen(ansi)) return false
  if (!/\?\s*for shortcuts|^\s*>\s*$/m.test(foot)) return false
  return !/\b(?:approve|reject|proceed|confirm|allow|deny)\b|\?\s*$/im.test(foot.replace(/\?\s*for shortcuts/gi, '').replace(/\/artifact to review/gi, ''))
}

// All of a question, in one line: what it's about, what it asks and its answers. The same only for
// the same question (server/notify.js makes its id from it).
export const markOf = (q) => JSON.stringify([q.kind, q.title || '', q.above?.length ? q.above : q.ask || [], (q.tabs || []).map((t) => t.label), (q.options || []).map((o) => [o.n ?? null, o.label, o.desc || '']), !!q.other, !!q.chat])
// The same for two looks at one question, whose screen may have been drawn again between them: the room
// left round what it's about (at either end, under its heading, over what it asks) says nothing of it, so
// one blank line there counts as many do. All that's in it counts as it is, its own blank lines too: so
// that's only where the line over or under the room is known to be the agent's own (q, the question as it's
// read here). Codex's has what it asks at its head and ends with the command; Claude Code's has its heading
// over a command, and what it asks last; Antigravity CLI's only what it asks. loose: where only its No is
// taken, an agent's own working line over it ("✻ Thinking… (12s)", at the screen's edge), read with it where
// its start can't be told, isn't of it either.
const WORKS = /^[✻✳✶✽✢\u2801-\u28ff]\s+\S.*(?:…|\b\d+s\b)/
function evenly(above, q, loose) {
  const ls = blankEnds(loose ? above.map((l) => (WORKS.test(l) ? '' : l)) : above)
  const gap = (from, step) => { let n = 0; while (ls[from + step * n] === '') n++; if (n > 1) ls.splice(step > 0 ? from : from - n + 1, n - 1) }
  if (q.shows && (q.shows.codex || COMMAND.test(ls[0] || ''))) gap(1, 1)
  if ((q.roles || (q.shows && !q.shows.codex)) && /\?$/.test(ls.at(-1) || '')) gap(ls.length - 2, -1)
  return ls
}
export function steady(mark, q, loose = false) {
  try {
    const m = JSON.parse(mark)
    return Array.isArray(m?.[2]) && m[2].every((l) => typeof l === 'string') ? JSON.stringify([...m.slice(0, 2), evenly(m[2], q, loose), ...m.slice(3)]) : mark
  } catch { return mark }
}
// Whether an answer lets something happen (a permission, a plan), rather than chooses.
export const lets = (q) => q?.kind === 'menu' && (!!q.shortcuts || q.options.some((o) => /^(?:yes|approve|allow|accept|run|proceed|trust|continue)\b/i.test(o.label)))

// An answer that turns it down, which lets nothing happen.
// ("No sandbox, run it anyway" and "No limit" aren't one: its No stands alone, or before a comma or what's
// in brackets, with nothing after it that goes ahead.)
const DOWN = /^(?:no|deny|cancel|reject|decline)(?:\s+(?:once|all|always|it|this|changes?|request|command))?(?=\s*(?:$|[,(.;:]|[–—-]\s))/i
const GOES = /\b(?:run|allow|accept|approve|proceed|continue|yes|anyway)\b/i
const down = (label) => DOWN.test(label) && !GOES.test(String(label).replace(/\b(?:don['’]t|do not|not|never|without) \w+/gi, ''))
export const turnsDown = (q, o) => o.key === 'esc' || (!!q.roles?.deny && o.n === q.roles.deny) || down(o.label)

// A question as an agent's own Chat has it (Console.jsx): one that lets something happen with all of what
// it's about, open. Where some of that is missing (cut: the agent left it out, or it's longer than what's
// read), only its No is answered there, and the rest in its Terminal, where all of it can be read.
// A "(y/n)" line has nothing over it to tell where what it's about starts: every line over it is shown, and
// it's the same there, only its No. (A shortcut's banner, a subagent's that waits, as it is.)
export function inChat(q) {
  const no = (o) => down(o.label)
  if (q?.over) return { ...q, context: q.over.join('\n'), full: true, terminal: true, options: q.options.map((o) => (no(o) ? o : { ...o, terminal: true })) }
  if (!lets(q) || q.shortcuts) return q
  const off = q.cut && !q.terminal ? { terminal: true, options: q.options.map((o) => (no(o) ? o : { ...o, terminal: true })) } : {}
  return { ...q, ...(q.roles ? {} : { context: q.shows?.text || aboutOf(q), full: true }), ...off }
}
// (Where there's no telling which of the lines over it are its own: all of them, but the question.)
function aboutOf(q) {
  let own = blankEnds((q.above || []).map((l) => (EDGE.test(l) ? '' : l.replace(/^(\s*)[│┃]\s?/, '$1').replace(/\s*[│┃]\s*$/, ''))))
  if (/\?$/.test(own.at(-1) || '')) own = blankEnds(own.slice(0, -1))
  const pad = Math.min(...own.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length))
  return own.length ? own.map((l) => l.slice(pad)).join('\n') : null
}

// A card's key: another command or edit is another card, at its top again, not where you had scrolled the
// last one. (Not where lines of the chat's may be among its own, which move.)
export const newAt = (q) => (lets(q) && (q.shows || (q.roles && !q.terminal)) ? markOf(q) : q.kind)

// What a card's answer was given for, sent with it: the input route (server/index.js) and the
// phone's inbox (server/inbox.js) type it only while the same question is up, all of it, and, for
// keys that move its pointer, with its pointer where it was. A page from before that sent all of it
// (no mark) can choose, but lets something happen only where the words it did send have all of the
// question in them (covers): a short command's do.
export function expectOf(q, steps = []) {
  if (!q) return null
  const moves = steps.some((st) => (st.keys || []).some((k) => k === 'up' || k === 'down'))
  return { title: q.title || '', ask: q.ask || [], options: q.options.map((o) => o.label), mark: markOf(q), ...(q.arrows ? { at: q.at } : {}), ...(moves && !q.arrows ? { sel: q.options.findIndex((o) => o.selected) } : {}) }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
function covers(q, ask) {
  const own = (q.above || []).map((l) => l.replace(/[│┃]/g, '').trim()).filter(Boolean)
  return own.length > 0 && !q.shortcuts && !q.cut && !q.terminal && Array.isArray(ask) && ask.length >= own.length && same(ask.slice(-own.length), own)
}
export const sameQuestion = (q, want) => !!q && !!want && same([q.title || '', q.options.map((o) => o.label)], [want.title || '', want.options || []])
  && (want.mark !== undefined ? steady(markOf(q), q) === steady(want.mark, q) : lets(q) ? covers(q, want.ask) : same(q.ask || [], want.ask || []))
  && (want.at === undefined || q.at === want.at) // a menu without numbers: its pointer where it was
  && (want.sel === undefined || q.options.findIndex((o) => o.selected) === want.sel)

// Codex's question with no answers to pick from ("Question 1/2 (2 unanswered)", what it asks, a line to
// write on: codex-rs/tui/src/bottom_pane/request_user_input): write, an answer in your own words. Only
// at the foot of its screen, its hint last, and where Enter is what sends it (its keys can be changed).
function writeIn(lines) {
  let end = lines.length - 1
  while (end >= 0 && !lines[end].trim()) end--
  let hint = -1
  for (let i = end; i >= Math.max(0, end - 2); i--) if (/^\s*enter to submit (?:answer|all)\b/.test(lines[i])) hint = i
  if (hint < 0) return null
  let head = -1
  for (let i = hint - 1; i >= Math.max(0, hint - 40); i--) if (/^\s*Question \d+\/\d+(?: \(\d+ unanswered\))?\s*$/.test(lines[i])) { head = i; break }
  if (head < 0) return null
  const body = lines.slice(head + 1, hint)
  const box = body.findIndex((l) => /^\s*›(?:\s|$)/.test(l))
  if (box < 0 || body.some((l) => OPTION.test(l))) return null
  const [, at, of] = /(\d+)\/(\d+)/.exec(lines[head])
  return { kind: 'question', write: true, tabs: [], title: body.slice(0, box).map((l) => l.trim()).filter(Boolean).join(' '), step: Number(of) > 1 ? { at: Number(at), of: Number(of) } : null, ask: [], context: null, multi: false, options: [], other: null, chat: null }
}

export function parseScreen(ansi) {
  const raw = String(ansi || '').split('\n')
  const lines = raw.map(strip)
  const write = writeIn(lines)
  if (write) return write
  // Work on the bottom of the screen: from the last tab row or the start of the last menu.
  let tabRow = -1
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 60); i--) if (/^\s*←.*→\s*$/.test(lines[i]) && /[☐☒✔]/.test(lines[i])) { tabRow = i; break }
  const firstOpt = (() => { let k = -1; for (let i = lines.length - 1; i >= Math.max(0, lines.length - 40); i--) { if (OPTION.test(lines[i])) k = i; else if (k >= 0 && RULE.test(lines[i]) && i < k - 12) break } return k })()
  // A menu without numbers below everything numbered (a numbered list in the chat above it isn't it).
  const arrows = tabRow < 0 ? arrowMenu(lines) : null
  if (arrows && (firstOpt < 0 || !lines.slice(arrows.start).some((l) => OPTION.test(l)))) return arrows.q
  if (tabRow < 0 && firstOpt < 0) return shortcutPrompt(lines)
  // A menu starts at its last "1." (a numbered list in the chat just above isn't part of it).
  let first = firstOpt
  if (tabRow < 0) for (let i = lines.length - 1; i > firstOpt; i--) if (OPTION.exec(lines[i])?.[1] === '1') { first = i; break }
  const start = tabRow >= 0 ? tabRow + 1 : first
  // What a menu asks sits just above it ("Do you want to proceed?" and what it's about), up to
  // the rule or box it starts in.
  const ask = []
  if (tabRow < 0) for (let i = start - 1; i >= Math.max(0, start - 12) && !EDGE.test(lines[i]); i--) { const l = lines[i].replace(/[│┃]/g, '').trim(); if (l) ask.unshift(l) }

  // Tabs: "☒ Fruit  ☐ Colors  ✔ Submit"; the open one has a background colour.
  let tabs = []
  if (tabRow >= 0) {
    const hit = /\x1b\[[0-9;]*48;[0-9;]*m([^\x1b]*)/.exec(raw[tabRow])
    const activeText = hit ? strip(hit[1]).replace(/[☐☒✔]/g, '').trim() : null
    tabs = [...lines[tabRow].matchAll(/([☐☒✔])\s+([^☐☒✔→]+?)(?=\s{2,}|\s*[☐☒✔→]|$)/g)].map((m) => ({ label: m[2].trim(), done: m[1] === '☒', submit: m[1] === '✔', active: m[2].trim() === activeText }))
  }

  const body = lines.slice(start).filter((l) => !/(Enter to (select|confirm)|Esc to cancel|to navigate)/i.test(l))
  // Review step: "Review your answers" with ● question / → answer pairs.
  if (body.some((l) => /Review your answers/i.test(l))) {
    const review = []
    body.forEach((l, i) => { const q = /^\s*●\s+(.*)$/.exec(l); if (q) review.push({ q: q[1].trim(), a: (/^\s*→\s+(.*)$/.exec(body[i + 1] || '') || [])[1] || '' }) })
    const opts = body.map((l) => OPTION.exec(l)).filter(Boolean).map((m) => ({ n: m[1], label: m[2].trim() }))
    return { kind: 'review', tabs, review, above: review.map((r) => `${r.q}\n${r.a}`), options: opts }
  }

  const title = []
  const options = []
  for (const l of body) {
    if (RULE.test(l)) continue
    const m = OPTION.exec(l)
    if (m) {
      let label = m[2].trim()
      const box = /^\[([ ✔x])\]\s*(.*)$/.exec(label)
      const checked = box ? box[1] !== ' ' : null
      if (box) label = box[2]
      options.push({ n: m[1], label, desc: '', checked, selected: /^\s*[❯›>]/.test(l) })
      continue
    }
    if (!l.trim()) continue
    if (options.length) {
      const last = options.at(-1)
      // An indented line under an option is its description ("Submit" under a checkbox list is the confirm row).
      if (/^\s{3,}\S/.test(l) && !/^\s*Submit\s*$/.test(l)) last.desc = last.desc ? `${last.desc} ${l.trim()}` : l.trim()
    } else title.push(l.trim())
  }
  if (!options.length) return null
  const multi = options.some((o) => o.checked != null)
  const other = options.find((o) => /^Type something\.?$/i.test(o.label))
  const chat = options.find((o) => /^Chat about this$/i.test(o.label))
  const amend = tabRow < 0 && !multi && lines.slice(start).some((l) => AMEND.test(l))
  const agy = tabRow < 0 && !multi && (amend || ask.some((l) => AGY_ASK.test(l)) || options.some((o) => AGY_WORDS.test(o.label)))
  let about = null
  if (agy) {
    // Its prompt takes the place of its input box: a box under the answers means this is words on
    // the screen (a reply, a file it printed), not its prompt.
    let last = start
    for (let i = start; i < lines.length; i++) if (OPTION.test(lines[i])) last = i
    if (lines.slice(last + 1).some((l) => RULE.test(l))) return null
    let at = start - 1
    while (at > 0 && !lines[at].trim()) at--
    about = agyAbout(lines, at)
  }
  const above = tabRow >= 0 ? title : aboveOf(lines, start, agy ? about.from ?? 0 : null)
  const shows = tabRow >= 0 || agy ? null : wholeOf(lines, start, raw)
  const cut = tabRow < 0 && (agy ? above.some(cutBy) && about.certain : above.some(cutBy) || !!shows?.bare || !startsIn(lines, start))
  return {
    kind: tabRow >= 0 ? 'question' : 'menu',
    tabs,
    title: title.slice(-3).join(' '),
    ask,
    above,
    shows,
    context: tabRow >= 0 ? null : agy ? about.text || null : contextOf(lines, start),
    multi,
    // (Its "always" answers, and every answer where what it asks about isn't certain, in its terminal.)
    options: options.filter((o) => o !== other && o !== chat).map((o) => (agy && (!about.certain || (/^yes\b/i.test(o.label) && ALWAYS.test(`${o.label} ${o.desc || ''}`))) ? { ...o, terminal: true } : o)),
    other,
    chat,
    ...(agy ? { roles: about.certain ? rolesOf(options) : { approve: null, deny: null }, full: true, ...(about.certain ? {} : { terminal: true }) } : {}),
    ...(amend && about?.certain ? { amend: true } : {}),
    ...(cut ? { cut: true } : {}),
  }
}
