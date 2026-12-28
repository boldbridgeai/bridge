// Reads a blocked agent's screen into a question: tabs, title, options, review. Used by Question.jsx,
// and by the server for notifications (server/notify.js), so both read a question the same way.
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

// All of what a numbered menu asks about, where it's certain the screen shows all of it: for a small
// view, which takes a Yes only under the whole of it (server/notify.js question). null otherwise, and
// the question is answered where it shows (the agent's own view). Certain:
//   a panel's (Claude Code's): from its own rule, at the line's start and across it, down to the
//     question. What's in the panel is indented, so a rule a command prints or holds isn't one;
//   Codex's: under its own words ("Would you like to run the following command?"), said once.
// Never one the agent itself cut ("… +12 lines").
const PANEL = /^[─━]{20,}\s*$/
const CODEX_ASK = /^\s{0,2}Would you like to [^?]{3,80}\?\s*$/
const LEFT_OUT = /^\s*(?:…|\.{3})\s*(?:\+\s*)?\(?\d+\s+(?:more\s+)?lines?\b/im
function wholeOf(lines, start) {
  const words = (from) => {
    const out = blankEnds(lines.slice(from, start).map((l) => (DASH.test(l) ? '' : l.replace(/\s+$/, ''))))
    if (!out.length || out.some((l) => LEFT_OUT.test(l))) return null
    const pad = Math.min(...out.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length))
    return out.map((l) => l.slice(pad)).join('\n')
  }
  const asked = []
  for (let i = 0; i < start; i++) if (CODEX_ASK.test(lines[i])) asked.push(i)
  if (asked.length) return asked.length === 1 ? words(asked[0] + 1) : null
  let top = -1
  for (let i = start - 1; i >= 0; i--) if (PANEL.test(lines[i])) { top = i; break }
  if (top < 0) return null
  const c = words(top + 1)
  if (!c) return null
  // The question itself, and "Bash command" at its head, are said over it.
  const ls = c.split('\n')
  for (let i = ls.length - 1; i >= 0 && i >= ls.length - 4; i--) if (/\?\s*$/.test(ls[i])) { ls.splice(i, 1); break }
  const own = blankEnds(/^Bash command$/.test(ls[0]) ? ls.slice(1) : ls)
  const pad = Math.min(...own.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length))
  return own.map((l) => l.slice(pad)).join('\n') || null
}

// Every line drawn above a menu's answers, as it is: from its panel's own rule, or all that was read
// where there's none (Codex's, a long one, and Antigravity CLI's, whose lines aren't indented: own).
// It tells one question from another (markOf): two that end alike are never taken for each other.
function aboveOf(lines, start, own = false) {
  let top = -1
  if (!own) for (let i = start - 1; i >= 0; i--) if (PANEL.test(lines[i])) { top = i; break }
  return lines.slice(top + 1, start).map((l) => l.replace(/\s+$/, ''))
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
  return { start, q: { kind: 'menu', arrows: true, at: options.findIndex((o) => o.selected), tabs: [], title: '', ask, above: aboveOf(lines, start), context: contextOf(lines, start), multi: false, options, other: null, chat: null } }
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
  // (Its agent may still be at work over it, a clock ticking: what's right above it, no more.)
  return { kind: 'menu', shortcuts: true, tabs: [], title: '', ask, above: ask, context, multi: false, options, other: null, chat: null }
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
const blankEnds = (ls) => { let a = 0, b = ls.length; while (a < b && !ls[a].trim()) a++; while (b > a && !ls[b - 1].trim()) b--; return ls.slice(a, b) }
const atStart = (l) => /^\S/.test(l)
// What its prompt is about, and whether it's certain (see above). lines: the screen's; at: its
// question's line.
function agyAbout(lines, at) {
  const heads = []
  for (let i = 0; i < at; i++) if (/^Requesting permission for:?\s*$/.test(lines[i])) heads.push(i)
  if (heads.length) {
    const body = blankEnds(lines.slice(heads.at(-1) + 1, at))
    return { text: body.join('\n'), certain: heads.length === 1 && body.length > 0 }
  }
  for (let i = at - 1; i >= Math.max(0, at - 40); i--) {
    // Its own box: a rule across the line, its title over it.
    if (/^[─━]{20,}\s*$/.test(lines[i])) {
      const body = blankEnds(lines.slice(i + 1, at)).filter((l) => !/shift\+tab to/i.test(l))
      return { text: body.map((l) => l.trim()).join('\n'), certain: body.some((l) => /^\s*(?:Read|Write|Create|Edit|Delete|Path|URL|Tool|Server|Command):\s*\S/.test(l)) }
    }
  }
  // A file edit's: "Edit src/date.js" and its changes under it.
  const edits = []
  for (let i = Math.max(0, at - 40); i < at; i++) if (/^(?:Edit|Create|Write|Overwrite) \S/.test(lines[i])) edits.push(i)
  if (edits.length === 1) return { text: blankEnds(lines.slice(edits[0], at)).filter((l) => !/shift\+tab to/i.test(l)).join('\n'), certain: true }
  // A tool's name alone on its line just over the question ("tool:search_web", "github/create_issue",
  // "search_threads (server: gmail)").
  let k = at - 1
  while (k >= 0 && !lines[k].trim()) k--
  if (k >= 0 && atStart(lines[k]) && /^(?:tool:\S+|mcp\([^)\s]+\)|[\w.-]+\/[\w.-]+|[\w.-]+ \(server: [\w.-]+\))\s*$/.test(lines[k]) && (k === 0 || !lines[k - 1].trim())) return { text: lines[k].trim(), certain: true }
  return { text: blankEnds(lines.slice(Math.max(0, at - 12), at)).join('\n'), certain: false }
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
export const markOf = (q) => JSON.stringify([q.kind, q.title || '', q.ask || [], q.above || [], (q.tabs || []).map((t) => t.label), (q.options || []).map((o) => [o.n ?? null, o.label, o.desc || '']), !!q.other, !!q.chat])
// Whether an answer lets something happen (a permission, a plan), rather than chooses.
export const lets = (q) => q?.kind === 'menu' && (!!q.shortcuts || q.options.some((o) => /^(?:yes|approve|allow|accept|run|proceed|trust|continue)\b/i.test(o.label)))

// What a card's answer was given for, sent with it: the input route (server/index.js) and the
// phone's inbox (server/inbox.js) type it only while the same question is up, all of it, and, for
// keys that move its pointer, with its pointer where it was. A page from before that sent all of it
// (no mark) can choose, but not let something happen.
export function expectOf(q, steps = []) {
  if (!q) return null
  const moves = steps.some((st) => (st.keys || []).some((k) => k === 'up' || k === 'down'))
  return { title: q.title || '', ask: q.ask || [], options: q.options.map((o) => o.label), mark: markOf(q), ...(q.arrows ? { at: q.at } : {}), ...(moves && !q.arrows ? { sel: q.options.findIndex((o) => o.selected) } : {}) }
}
export const sameQuestion = (q, want) => !!q && !!want && JSON.stringify([q.title || '', q.ask || [], q.options.map((o) => o.label)]) === JSON.stringify([want.title || '', want.ask || [], want.options || []])
  && (want.mark === undefined ? !lets(q) : markOf(q) === want.mark)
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
  return {
    kind: tabRow >= 0 ? 'question' : 'menu',
    tabs,
    title: title.slice(-3).join(' '),
    ask,
    above: tabRow >= 0 ? title : aboveOf(lines, start, agy),
    context: tabRow >= 0 ? null : agy ? about.text || null : contextOf(lines, start),
    whole: tabRow >= 0 || agy ? null : wholeOf(lines, start),
    multi,
    // (Its "always" answers, and every answer where what it asks about isn't certain, in its terminal.)
    options: options.filter((o) => o !== other && o !== chat).map((o) => (agy && (!about.certain || (/^yes\b/i.test(o.label) && ALWAYS.test(`${o.label} ${o.desc || ''}`))) ? { ...o, terminal: true } : o)),
    other,
    chat,
    ...(agy ? { roles: about.certain ? rolesOf(options) : { approve: null, deny: null }, full: true, ...(about.certain ? {} : { terminal: true }) } : {}),
    ...(amend && about?.certain ? { amend: true } : {}),
  }
}
