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
  return { start, q: { kind: 'menu', arrows: true, at: options.findIndex((o) => o.selected), tabs: [], title: '', ask, context: contextOf(lines, start), multi: false, options, other: null, chat: null } }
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
  return { kind: 'menu', shortcuts: true, tabs: [], title: '', ask, context, multi: false, options, other: null, chat: null }
}

// Antigravity CLI's permission prompts ("Run this command?", "Accept this file edit?", "Allow
// creation of this file?", "Allow access to this file?", "Allow access to this URL?", "Allow read
// access to this path?", "Grant requested permission?"): numbered answers, 1 picks the first,
// often with "↑/↓ Navigate · tab Amend" under them (antigravity.google/docs/cli/modes; its issues
// 189, 1492, 1511 and 2557). Its answers by what they do: approve, the first Yes; always, the
// "always allow in this conversation" one, never one it would keep in its settings.json or one that
// opens files outside the workspace to it for good ("always allow non-workspace access"), which
// are only ever picked in the card itself, where their words show; deny, the first No that isn't
// "always deny". And amend, where it says so: with that No highlighted, Tab, what to do instead
// and Enter turn it down and tell the agent so. (Esc doesn't dismiss a file edit's.)
const AMEND = /\btab\s+Amend\b/i
const AGY_ASK = /^(?:Run this command|Accept this file edit|Allow creation of this file|Allow access to this (?:file|URL)|Allow read access to this path|Allow calling this tool|Grant requested permission)\?$/i
function rolesOf(options) {
  const yes = options.find((o) => /^yes\b/i.test(o.label))
  const always = options.find((o) => /\balways allow\b/i.test(o.label) && /\bin this conversation\b/i.test(o.label) && !/settings\.json|non-workspace/i.test(o.label))
  const no = options.find((o) => /^no\b/i.test(o.label) && !/\balways deny\b/i.test(o.label))
  return { approve: yes?.n || null, always: always?.n || null, deny: no?.n || null }
}
// What it asks about, where no rule or box is drawn above it: the lines over its question (the
// command, the file, the reason), from under its "Requesting permission for:" where it says that
// (what's above is the conversation), without its own hints.
const aboutOf = (ask) => {
  const head = ask.findLastIndex((l) => /^Requesting permission for:?$/i.test(l))
  const out = ask.slice(head + 1).filter((l) => !/\?\s*$/.test(l) && !/shift\+tab to/i.test(l))
  return out.length ? out.join('\n') : null
}

export function parseScreen(ansi) {
  const raw = String(ansi || '').split('\n')
  const lines = raw.map(strip)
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
    return { kind: 'review', tabs, review, options: opts }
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
  const agy = tabRow < 0 && !multi && (amend || ask.some((l) => AGY_ASK.test(l)))
  return {
    kind: tabRow >= 0 ? 'question' : 'menu',
    tabs,
    title: title.slice(-3).join(' '),
    ask,
    context: tabRow >= 0 ? null : contextOf(lines, start) || (agy ? aboutOf(ask) : null),
    multi,
    options: options.filter((o) => o !== other && o !== chat),
    other,
    chat,
    ...(agy ? { roles: rolesOf(options) } : {}),
    ...(amend ? { amend: true } : {}),
  }
}
