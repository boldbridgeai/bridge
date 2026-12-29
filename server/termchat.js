// Chat for an agent whose conversation Bridge AI can't read from its own logs (agents.js: no
// caps.chat: OpenCode, Amp, Goose, Crush, Grok, Aider, Muse, Kiro CLI, Kimi Code, Auggie, Droid,
// Mistral Vibe, and your own agents), and for one whose log isn't found (Antigravity CLI's, until
// its first message has gone in; index.js chatOf). What you sent it, as Bridge AI typed it in (or
// gave it as its first message), each followed by what its terminal showed after it, cleaned into a
// reply: the lines below your message as the agent echoed it, down to its input box and the hints
// under it, without its working line, the box's borders or its reply marks. A reply is looked for
// while your message is still in the terminal's last lines, and kept once found, so it stays when the
// terminal has scrolled on. Where none can be found (the agent redrew its screen without your
// message on it), there's no reply and Chat says the replies show in the terminal. Every message
// says it's from the terminal (terminal: true), and none is ever made up.
//   noteSent(paneId, text, { opening, entered, mid })  a message that went into the agent (promptsafe.js
//                               typeIn, or its first message at launch: opening); entered: when its
//                               Enter was pressed; mid: while the agent worked
//   transcript(agent, read, { screen, since })  { supported, terminal, messages } for Chat; read(paneId,
//                               lines): the terminal's last lines (runtime read, ANSI). screen: with
//                               nothing sent through Bridge AI (all typed in its terminal), what its
//                               terminal shows last, as one message (for an agent whose log can't be
//                               read: index.js chatOf); since: only what was sent after then (ms)
//   preview(paneId)             its last message, as kept, for board tiles
//   matches(paneId, messages, since)   whether a log found for it has what Bridge AI sent it
//   lastSent(paneId)            when the last message went in (ms), 0 for none
//   sentTo(paneId)              what went in, oldest first: [{ text, in (ms), mid, opening }] (whosechat.js)
//   forget(runs, { lasting })   what went into a bot's own terminals, forgotten (frontdesk.js forgetRunsOf)
// Kept in cache/termchat.json, the latest PER_PANE messages of the latest PANES agents.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { cacheFile, writeFileAtomic } from './paths.js'
import { paneKey } from './scope.js'
import { excerpt } from '../shared/excerpt.js'

const inAt = (t) => t.in || Date.parse(t.at) - 5000 || 0 // (one kept by a version from before: a while after its Enter)
const PER_PANE = 60 // messages kept for each agent
const PANES = 200 // agents kept
const LINES = 800 // of the terminal looked through for replies
const REPLY_MAX = 20000

// eslint-disable-next-line no-control-regex
export const plain = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b[()][A-Z0-9]/g, '').replace(/\x1b[=>78]/g, '').replace(/\r/g, '')
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()

// A line as its words: the borders a box draws round it taken off (│ … │, ┃, ║), and the marks an
// agent puts before a reply or your message (✦ Gemini's and Antigravity's, ⏺ ● Claude Code's, > ›
// ❯ a prompt's).
const BORDER_L = /^\s*[│┃║|]\s?/
const BORDER_R = /\s?[│┃║|]\s*$/
export const unboxed = (l) => String(l).replace(BORDER_L, '').replace(BORDER_R, '').replace(/\s+$/, '')
const MARK = /^\s*(?:[✦⏺●◆◇▸▶•✻✳✶✢✽∙·]|[>›❯»](?=\s))\s?/
// Not part of a reply: a rule or a box's edge, the working line (a spinner and esc to cancel, or a
// word ending in "…" with a time), and the hints a terminal agent shows under its box (Codex's
// status line among them: "GPT-6.3-Astra high · Context 0% used · ~/shop", codex-rs/tui
// chatwidget/status_surfaces.rs).
const RULE = /^\s*[╭╮╰╯┌┐└┘├┤┬┴┼─━═╌┄┈╍┅┉\-_=]{3,}.*$|^\s*[╭╮╰╯┌┐└┘─━═]+\s*$/
const WORKING = /(esc|escape|⎋)\s*(to\s+)?(interrupt|cancel|stop)|ctrl\+c\s+to\s+(interrupt|cancel|stop)|press esc to stop|^\s*[⠀-⣿◐◓◑◒|/\\-]\s+\S.*(…|\.\.\.)\s*(\(\d+s?.*\))?\s*$|^\s*[A-Z][\w' -]{1,40}(…|\.\.\.)\s*\(?\d+s\)?\s*$/i
const HINT = /\?\s*for shortcuts|alt\+m to send|shift\+tab|ctrl\+[a-z]\s|tokens?\b.*(left|used)|context (left|window)|\d+%\s*(context|left)|context \d+% used|\/help\b|accept edits|auto-accept|yolo mode|bypass permissions|type your message|ask anything|send a message|@path\/to\/file|press enter|enter to send|for commands/i
const PROMPT = /^\s*(?:[│┃|]\s*)?[>›❯»*]\s*(?:[│┃|]\s*)?$/

// Where the agent's input box and what's under it begin, from the bottom: the last lines of rules,
// a box's edges, an empty prompt, hints, and blank lines (at most 16 lines up).
export function chromeFrom(lines) {
  // (The rows under what's drawn, empty, first: a terminal is as tall as it is.)
  let bottom = lines.length
  while (bottom > 0 && !lines[bottom - 1].trim()) bottom--
  let at = bottom
  let box = false
  for (let i = bottom - 1; i >= Math.max(0, bottom - 16); i--) {
    const l = lines[i]
    const w = unboxed(l).trim()
    if (!l.trim() || RULE.test(l) || PROMPT.test(l) || HINT.test(l) || WORKING.test(w) || /^[\s╭╮╰╯┌┐└┘│─━]+$/.test(l)) { at = i; continue }
    // A prompt line with something typed in it, inside the box: still the box. Codex's box has no
    // edges: its "› " line with what's typed (or its placeholder) right over its hints.
    if (/^\s*[│┃|]?\s*[>›❯]\s+\S/.test(l) && i > 0 && (RULE.test(lines[i - 1]) || /^\s*[╭┌]/.test(lines[i - 1]))) { at = i; continue }
    if (!box && /^\s*›\s+\S/.test(l) && lines.slice(i + 1, bottom).some((x) => HINT.test(x))) { box = true; at = i; continue }
    break
  }
  return at
}

// Where your message shows on screen, by its first line's first 48 characters: a line it starts
// (after a prompt's mark: "> fix the header"), else one it's in that isn't a reply's (a reply that
// says your words back, "● Done: fix the header", isn't where you said them). One an agent shows only
// as "[Pasted text #1]" isn't found, and gets no reply.
const startOf = (text) => norm(String(text).split('\n').find((l) => l.trim()) || '').slice(0, 48)
function findEcho(lines, text, before) {
  const want = startOf(text)
  if (!want) return -1
  const top = Math.min(before, lines.length) - 1
  for (let i = top; i >= 0; i--) if (norm(unboxed(lines[i]).replace(MARK, '')).startsWith(want)) return i
  for (let i = top; i >= 0; i--) if (!REPLY_MARK.test(unboxed(lines[i])) && norm(unboxed(lines[i])).includes(want)) return i
  return -1
}
// How many lines from there it takes: its lines as they show, each found in turn (a long one, wrapped,
// counted by its words).
function echoEnd(lines, at, text) {
  const words = norm(text)
  let seen = ''
  let i = at
  for (; i < lines.length && i < at + 400; i++) {
    const w = norm(unboxed(lines[i]).replace(MARK, ''))
    if (!w) { if (seen.length >= words.length) break; continue }
    if (!words.includes(w) && !(i === at)) break
    seen = `${seen} ${w}`.trim()
    if (seen.length >= words.length) { i++; break }
  }
  return i
}
// A reply's lines as words: borders, the working line and hints off, the mark an agent puts before
// a reply (✦, ⏺, ●, Codex's •) off its first line and the indent under it off the rest; blank lines
// at its ends and more than one together gone.
const REPLY_MARK = /^(\s*)[✦⏺●◆•](\s?)/
// Antigravity CLI's own lines between its words, as its issues' captures show them (1471, 126,
// 1257, 1539, 1805, 39; its docs' pictures, docs/cli/modes), each at the start of its line (its
// replies are indented, so nothing the model writes can pass for one): its steps, a row of their own
// in its own shapes ("● Bash(npm test)", "● github/search_issues(…)", "● Explored 2 files (…)",
// "○ Running (…)", "● Requested Permission: …"), with what they printed right under them ("<output
// +31 lines>", "⎿ Read 3 lines", a row it wrapped) down to the next blank line; its thinking,
// "▸ Thought for 6s, 212 tokens" with its title indented under it ("○ Thought for 3s (…)" is a row);
// "… 3 more actions (…) …"; its "2/5 steps" checklist, its "1 artifact · /artifact to review", its
// tips ("└ Tip: …") and a source it cites ("▸ example.com · https://…").
const AGY_STEP = /^[●○◉] (?:[A-Z][A-Za-z]*\(|[\w.-]+\/[\w.-]+\(|(?:Explored|Ran|Called|Spawned|Edited|Created|Wrote|Read|Searched|Fetched|Listed|Updated|Deleted) \d+ |Requested Permission: |Thought for \d|Running \(|Wrote |Edit |Create )/
const AGY_THOUGHT = /^[▸▾] Thought for \d[\dms. ]*s(?:, [\d.]+k? tokens)?\s*$|^Thought for \d+(?:\.\d+)?s\s*$/
const AGY_NOISE = /^(?:∴ Thinking|\d+\/\d+ steps\s*$|… \d+ more actions? \(.*\) …\s*$|└ Tip: |\d+ artifacts? · \/artifact to review\s*$|▸ [\w.-]+\.\w+ · https?:\/\/\S+\s*$)/
function agySteps(lines) {
  const out = []
  let inStep = false // under a step row, until a blank line
  let title = false // the line after "Thought for …": its title
  for (const l of lines) {
    if (AGY_STEP.test(l)) { inStep = true; title = false; continue }
    if (AGY_THOUGHT.test(l)) { inStep = false; title = true; continue }
    if (!l.trim()) { inStep = false; title = false; out.push(l); continue }
    if (inStep) continue
    if (title) { title = false; if (/^ {2}\S/.test(l)) continue }
    if (AGY_NOISE.test(l)) continue
    out.push(l)
  }
  return out
}
function cleanReply(lines, kind) {
  const kept = []
  for (const l of kind === 'agy' ? agySteps(lines) : lines) {
    if (RULE.test(l) || /^[\s╭╮╰╯┌┐└┘│─━]+$/.test(l)) continue
    const w = unboxed(l)
    if (WORKING.test(w)) continue
    if (!w.trim() && (!kept.length || !kept.at(-1).trim())) continue
    kept.push(w)
  }
  while (kept.length && !kept.at(-1).trim()) kept.pop()
  if (!kept.length) return ''
  const m = REPLY_MARK.exec(kept[0])
  if (m) kept[0] = kept[0].slice(m[0].length)
  const rest = kept.slice(m ? 1 : 0).filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length)
  const ind = rest.length ? Math.min(...rest) : 0
  return kept.map((l, i) => (i === 0 && m ? l : l.slice(Math.min(ind, l.match(/^ */)[0].length)))).join('\n').slice(0, REPLY_MAX).trim()
}

// What a terminal shows last, as words: its box, hints and working line left out (40 lines at most).
export function screenEnd(screen, kind) {
  const lines = plain(screen).split('\n')
  const end = chromeFrom(lines)
  return cleanReply(lines.slice(Math.max(0, end - 40), end), kind)
}

// The replies on screen, for messages sent in this order: { [id]: text } for each found. Looked for
// from the newest up, each above the one after it (a message sent twice, "yes", is the newest's
// where it shows last). A message's reply is what's between it and the next one found, or the box at
// the bottom for the last.
export function repliesFrom(screen, turns, kind) {
  const lines = plain(screen).split('\n')
  const end = chromeFrom(lines)
  const placed = []
  let to = end
  for (let k = turns.length - 1; k >= 0; k--) {
    const at = findEcho(lines, turns[k].text, to)
    if (at < 0) continue
    placed.unshift({ id: turns[k].id, at, after: echoEnd(lines, at, turns[k].text) })
    to = at
  }
  const out = {}
  for (let k = 0; k < placed.length; k++) {
    const f = placed[k]
    const stop = k + 1 < placed.length ? placed[k + 1].at : end
    const text = f.after < stop ? cleanReply(lines.slice(f.after, stop), kind) : ''
    if (text) out[f.id] = text
  }
  return out
}

export function makeTermChat({ file = cacheFile('termchat.json') } = {}) {
  let all = {}
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')) || {} } catch { all = {} }
  let timer = null
  const looked = new Map() // pane key -> when its terminal was last looked at
  const write = (what) => { fs.mkdirSync(path.dirname(file), { recursive: true }); writeFileAtomic(file, JSON.stringify(what)) }
  const save = () => {
    clearTimeout(timer)
    timer = setTimeout(() => { try { write(all) } catch { /* next time */ } }, 500)
    timer.unref?.()
  }
  function noteSent(paneId, text, { opening = false, entered = Date.now(), mid = false } = {}) {
    const said = String(text || '').trim()
    if (!paneId || !said) return
    const k = paneKey(paneId)
    const list = all[k] || []
    // (The same message noted twice, as it went in and as its route saw it go: once.)
    const last = list.at(-1)
    if (last && last.text === said && Date.now() - Date.parse(last.at) < 5000) return
    list.push({ id: crypto.randomBytes(4).toString('hex'), text: said.slice(0, 20000), at: new Date().toISOString(), in: entered, ...(mid && { mid: true }), ...(opening && { opening: true }) })
    all[k] = list.slice(-PER_PANE)
    // The oldest agents' go first.
    const keys = Object.keys(all)
    if (keys.length > PANES) for (const x of keys.sort((a, b) => Date.parse(all[a].at(-1)?.at || 0) - Date.parse(all[b].at(-1)?.at || 0)).slice(0, keys.length - PANES)) delete all[x]
    save()
  }
  const ends = new Map() // pane key -> { at, text }: what its terminal showed last (screen)
  async function transcript(agent, read, { screen = false, since = 0 } = {}) {
    const k = paneKey(agent.paneId)
    const list = (all[k] || []).filter((t) => inAt(t) > since)
    if (!list.length && screen && read) {
      let end = ends.get(k)
      if (!end || Date.now() - end.at > 1500) {
        let s = null
        try { s = await read(agent.paneId, 200) } catch { /* gone */ }
        end = { at: Date.now(), text: s == null ? end?.text || '' : screenEnd(s, agent.kind) }
        ends.set(k, end)
        if (ends.size > PANES) ends.delete(ends.keys().next().value)
      }
      return { supported: true, terminal: true, messages: end.text ? [{ id: 'tc-screen', role: 'assistant', text: end.text, ts: null, terminal: true, screen: true }] : [], more: null }
    }
    // (The terminal looked at once a second and a half at most: Chat's live feed asks twice a second.)
    if (list.length && read && Date.now() - (looked.get(k) || 0) > 1500) {
      looked.set(k, Date.now())
      let screen = null
      try { screen = await read(agent.paneId, LINES) } catch { /* gone: what was kept */ }
      if (screen != null) {
        const got = repliesFrom(screen, list, agent.kind)
        let changed = false
        for (const t of list) {
          if (got[t.id] && got[t.id] !== t.reply?.text) { t.reply = { text: got[t.id], at: t.reply?.text && got[t.id].startsWith(t.reply.text) ? t.reply.at : new Date().toISOString() }; changed = true }
        }
        if (changed) save()
      }
    }
    const messages = []
    for (const t of list) {
      messages.push({ id: `tc-${t.id}`, role: 'user', text: t.text, ts: t.at, terminal: true })
      if (t.reply?.text) messages.push({ id: `tc-${t.id}-r`, role: 'assistant', text: t.reply.text, ts: t.reply.at, terminal: true })
    }
    return { supported: true, terminal: true, messages, more: null }
  }
  // Its last message, for board tiles and Home (transcripts.js preview's shape): what it showed last
  // as kept, or what you sent last. Nothing read here.
  function preview(paneId, since = 0) {
    const t = (all[paneKey(paneId)] || []).at(-1)
    if (!t || inAt(t) <= since) return null
    const said = t.reply?.text || t.text
    return { text: excerpt(said, 220), said: said.slice(0, 4000), role: t.reply?.text ? 'assistant' : 'user', tool: null, ts: t.reply?.at || t.at }
  }
  // Whether a log found for it is its own: it has a message Bridge AI sent it (or none was sent).
  // (Antigravity CLI's says nothing of its folder: one begun by another agy at the same moment isn't.)
  // since: only by what was sent after then (ms): it has begun another conversation since the rest.
  function matches(paneId, messages, since = 0) {
    const sent = (all[paneKey(paneId)] || []).filter((t) => inAt(t) > since)
    if (!sent.length) return true
    const theirs = new Set((messages || []).filter((m) => m.role === 'user').map((m) => startOf(m.text)))
    return sent.some((t) => theirs.has(startOf(t.text)))
  }
  const lastSent = (paneId) => Date.parse((all[paneKey(paneId)] || []).at(-1)?.at || '') || 0
  const sentTo = (paneId) => (all[paneKey(paneId)] || []).map((t) => ({ text: t.text, in: inAt(t), mid: !!t.mid, opening: !!t.opening }))
  // What went into some terminals and what they showed, gone from here and written down at once: throws
  // when it couldn't be, with all of it kept for the next try. runs: [{ pane (its paneKey), from, to (ms),
  // lasting }], when each was theirs. lasting: that run was in one of Bridge AI's own terminals, whose id is
  // never given to another, so all that went in is its agent's; herdr gives them out again, so only what
  // went in while it was (its first message is noted just before from). Never past another agent's first.
  function forget(runs) {
    const next = { ...all }
    let had = false
    for (const { pane, from, to, lasting } of runs) {
      if (!next[pane]) continue
      const opened = next[pane].filter((t) => t.opening).map((t) => Date.parse(t.at))
      const until = Math.min(lasting ? Infinity : to, ...opened.filter((at) => at > from).map((at) => at - 1))
      const since = Math.max(-Infinity, ...opened.filter((at) => at <= from))
      const others = next[pane].filter((t) => { const at = Date.parse(t.at); return !(at <= until && at >= (lasting ? since : from - (t.opening ? 60000 : 0))) })
      if (others.length === next[pane].length) continue
      if (others.length) next[pane] = others
      else delete next[pane]
      ends.delete(pane)
      had = true
    }
    if (had) write(next)
    all = next
  }
  // Every message kept that says something (is(text, when it went in)), with its terminal's key.
  const find = (is) => Object.entries(all).flatMap(([pane, l]) => l.filter((t) => is(t.text, Date.parse(t.at))).map((t) => ({ pane, text: t.text, at: Date.parse(t.at) })))
  return { noteSent, transcript, preview, matches, lastSent, sentTo, forget, find }
}
