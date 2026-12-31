// Sending a message to an agent pastes it into the agent's input box and presses Enter.
//
// The rule:
// 1. It goes as soon as its agent is free, unless a live question is seen on its screen: before anything is
//    typed, and once more before the Enter. Seen, never supposed: a box, a reply or a message that isn't
//    recognised is no reason to hold one.
// 2. It's typed in once. A try that was stopped after that (a question came up, Bridge AI stopped) only gets the
//    Enter it lacks, where its words are the whole of the box; typed in again only where it's certain they never
//    arrived; else it comes back to you. What a try left in a box is never deleted.
// 3. It's for the conversation it was written in: with a new one begun, or that one over, it comes back to you.
//
// If something is already sitting in a box Bridge AI can read (a stray keystroke from the Terminal tab, a
// half-typed draft), the two would merge into one message. So look first, and clear it, and give it back.
// Then look again (agents.js submit.box): the message shows there before Enter goes, and leaves once Enter
// has taken it. When it doesn't, that's said, never that it went.
import { adapter, caps } from './agents.js'
import { isLocal } from './localhome.js'
import { stateOf } from './localgate.js'
import { asking, asksNow, boxHas, boxIs } from './asking.js'

// eslint-disable-next-line no-control-regex
const plain = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '').replace(/\r/g, '')
const RULE = /^\s*─{3,}/
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Each character of a line with how it's drawn: faint (dim or grey) and inverse (the cursor). The
// style is followed through the line's colour codes, which can arrive as \x1b[2m, \x1b[0;2m,
// \x1b[90m, \x1b[38;5;244m or a grey \x1b[38;2;r;g;bm, depending on the terminal layer.
function cells(line) {
  const st = { dim: false, grey: false, inverse: false }
  const out = []
  // eslint-disable-next-line no-control-regex
  for (const m of line.matchAll(/\x1b\[([\d;]*)m|\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*(?:\x07|\x1b\\)|([^\x1b])/gu)) {
    if (m[2] !== undefined) { out.push({ ch: m[2], faint: st.dim || st.grey, inverse: st.inverse }); continue }
    if (m[1] === undefined) continue // not a colour code
    const p = m[1] === '' ? [0] : m[1].split(';').map(Number)
    for (let i = 0; i < p.length; i++) {
      const n = p[i]
      if (n === 0) Object.assign(st, { dim: false, grey: false, inverse: false })
      else if (n === 2) st.dim = true
      else if (n === 22) st.dim = false
      else if (n === 7) st.inverse = true
      else if (n === 27) st.inverse = false
      else if (n === 39) st.grey = false
      else if ((n >= 30 && n <= 37) || (n >= 90 && n <= 97)) st.grey = n === 90
      else if (n === 38 || n === 48) {
        const fg = n === 38
        if (p[i + 1] === 5) { if (fg) st.grey = p[i + 2] >= 240 && p[i + 2] <= 250; i += 2 } // 256-colour grey
        else if (p[i + 1] === 2) { const [r, g, b] = p.slice(i + 2, i + 5); if (fg) st.grey = Math.max(r, g, b) - Math.min(r, g, b) < 12 && r > 90 && r < 170; i += 4 } // rgb grey
      }
    }
  }
  return out
}

// Whether the box's rows hold typed text, drawn plain. Claude draws its placeholder and its
// suggested next message faint, its cursor can sit on their first letter (inverse), and it greys
// the ❯ while it works, so: a letter after the ❯ that is neither faint nor the cursor.
function typedIn(rows) {
  let cursor = false
  return rows.some((row, k) => cells(row).slice(k ? 0 : 2).some((c) => {
    if (!c.ch.trim()) return false
    if (c.inverse && !cursor) { cursor = true; return false }
    return !c.faint
  }))
}

// Clears what's typed in the box with Backspace, then waits for it to redraw empty (a long one
// takes a moment). Not Ctrl+C: while the agent works, Ctrl+C stops its turn and leaves the text
// where it is, and when it's idle Claude takes it as the first of "press Ctrl-C again to exit".
async function clearBox(rt, paneId, left) {
  await rt.input(paneId, [{ keys: Array(Math.min(left.length + 4, 20000)).fill('backspace') }])
  for (let waited = 0; waited < 2000; waited += 100) {
    await sleep(100)
    if (!draftIn(await rt.read(paneId, 30))) return true
  }
  return false
}

// What's typed in the input box, '' when it's empty (Claude shows a dimmed placeholder or
// suggestion then), or null when there's no input box on screen at all (a menu, picker or panel is
// covering it).
export function draftIn(ansi) {
  const raw = String(ansi || '').split('\n')
  const lines = raw.map(plain)
  // The box is a prompt line (❯ or ›) right under a rule, closed by another rule.
  for (let i = lines.length - 1; i > 0; i--) {
    if (!/^[❯›][ \u00a0]/.test(lines[i]) || !RULE.test(lines[i - 1])) continue
    let end = i + 1
    while (end < lines.length && !RULE.test(lines[end])) end++
    if (!typedIn(raw.slice(i, end))) return ''
    const out = [lines[i].slice(2)]
    for (let j = i + 1; j < end; j++) out.push(lines[j].replace(/^ {2}/, ''))
    return out.join('\n').trim()
  }
  return null
}

// Codex's input box: the last "› " line near the bottom, with the lines under it while they hold
// text; empty when only its dim placeholder shows, null when there's none. Read cell by cell: when
// Codex knows the terminal's background the box has one of its own, which the placeholder's colour
// codes then carry too. Not a "›" Codex draws dim (your messages above the box, and the box itself
// while it takes nothing: codex-rs/tui/src/history_cell/messages.rs, bottom_pane/chat_composer.rs),
// nor a menu's selected row ("› 1. Yes", bottom_pane/picker_option.rs). A tall box (a long message
// on many lines) is found up to 30 lines up.
export function codexBox(s) {
  const lines = String(s || '').replace(/\r/g, '').split('\n')
  const text = (row) => row.map((c) => c.ch).join('').trim()
  const typed = (row) => row.some((c) => c.ch.trim() && !c.faint)
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 30); i--) {
    const row = cells(lines[i])
    if (row[0]?.ch !== '›' || row[0].faint || /^\d+\.\s/.test(text(row.slice(1)))) continue
    if (!typed(row.slice(1))) return ''
    const out = [text(row.slice(1))]
    // Its other lines, down to the blank one closing the box (or the dim hints under it).
    for (let j = i + 1; j < lines.length; j++) {
      const next = cells(lines[j])
      if (!typed(next)) break
      out.push(text(next))
    }
    return out.join('\n')
  }
  return null
}

// A one-line name for whatever is covering the input box, for the "held" note.
function coverName(ansi) {
  if (/Enter to select|Review your answers/.test(plain(String(ansi || '')))) return 'a question is waiting for your answer'
  const lines = plain(String(ansi || '')).split('\n').map((l) => l.trim()).filter((l) => l && !RULE.test(l))
  const hint = lines.slice(-6).find((l) => /esc to|enter to|↑\/↓|select/i.test(l))
  const title = lines.slice(-12).find((l) => /^[A-Z][\w ]{2,40}$/.test(l))
  return title ? `"${title}" is open` : hint ? `a menu is open (${hint.slice(0, 60)})` : 'a menu or dialog is open'
}

export class NotAtPrompt extends Error {
  constructor(reason) { super(`Not sent yet: ${reason} in the agent`); this.reason = reason; this.code = 'not_at_prompt' }
}

// Why a message is held while its agent waits on an answer (src: ModelChip.jsx heldWhy says it in your
// language), and whether it does: its state, or the runtime's own where Codex's log has a question of
// its own (asks.js), whose answer is a message like any other. takes: it says it waits on you with nothing to
// answer, its box free (Antigravity CLI after it wrote a plan: runtime/builtin.js).
export const WAITS = 'a question is waiting for your answer'
// One whose screen is a choice between a yes and a no, of a shape that isn't any agent's Bridge AI knows (asking.js
// asksNow).
export const MAY = 'it may be asking you something'
export const atQuestion = (agent) => !agent?.takes && (agent?.asking ? agent.asking.status : agent?.status) === 'blocked'

// Every agent is looked at before anything is typed in: its input box where Bridge AI can read it
// (caps.inputBox), else whether a question is up (asking.js). One that waits on an answer, or whose
// screen can't be read, gets nothing: its Enter could be a yes.
// keep: what's already typed in the box is never cleared to make room (a model menu's pick, which
// isn't worth anyone's half-typed message): held instead (NotAtPrompt).
const DRAFT = 'there\'s something typed in its box'
// What's there is this very text and nothing else, however its box wraps it, or as it shows a long paste
// ("[Pasted text #1 +20 lines]", "[Pasted Content 1234 chars]"): left by a try that didn't get to its Enter.
const bare = (s) => String(s || '').replace(/\s/g, '')
// (pastes: only what's known to have been typed in here is taken for a paste shown short.)
function ours(left, text, pastes = false) {
  const all = String(text || '').trim(), m = pastes && /^\[Pasted (?:text #\d+(?: \+(\d+) lines)?|Content (\d+) chars)\]$/.exec(String(left || '').trim())
  if (m) return m[2] ? Number(m[2]) === [...all].length : Number(m[1] || 0) === all.split(/\r\n?|\n/).length - 1
  return !!bare(all) && bare(left) === bare(all)
}
// anyway: Send Anyway, yours in Chat: typed in and sent, whatever its screen shows.
// typed: what an earlier try of this one typed there and didn't send (true: not known whether, as Bridge AI stopped).
// again: and you've said to send it again since. logged(text): whether the agent's own log has it, null where that
// can't be told. before: told right before it's typed in.
export async function promptSafe(rt, paneId, text, agent, { keep = false, held = false, anyway = false, typed = null, again = false, logged = null, before = null } = {}) {
  // (Its program gone, its terminal back at a shell: nothing is typed there, which would run it.)
  if (agent && await rt.agentGone?.(paneId)) throw new AgentGone(adapter(agent.kind).label)
  // (On a model of this computer's, with no way to it any more: localagents.js cutOff.)
  if (isLocal(agent?.accountId) && !stateOf(paneId)) throw new AgentGone(adapter(agent.kind).label, 'has to be started again')
  const words = typeof typed === 'string' ? typed : text
  if (anyway) return typeAnyway(rt, paneId, text, agent, typed && words, before)
  let cleared = null
  let screen = null
  if (atQuestion(agent)) throw new NotAtPrompt(WAITS)
  // One typed in before, to an agent whose box can be read: still there, it gets its Enter. The box empty: its
  // log has it, or it never came, and goes in now. Else (there's more in the box, or its log can't say): yours to
  // send again.
  if (readsBox(agent?.kind)) {
    let left = null
    for (const ms of typed ? [0, 150, 300, 500] : [0]) { if (ms) await sleep(ms); left = inBox(agent.kind, await rt.read(paneId, 40).catch(() => null)); if (left !== null) break }
    if (left && ours(left, words, !!typed)) return { ...(await typeIn(rt, paneId, words, agent, { there: true })), cleared }
    if (typed && !again) {
      if (left === null) throw new NotAtPrompt('its input box isn\'t showing')
      const went = left ? null : await logged?.(words)
      if (went) return { ok: true, taken: true, cleared }
      if (went !== false) throw new NotSent(adapter(agent.kind).label, typed === true)
    }
  }
  if (!agent || caps(agent.kind).inputBox) {
    try { screen = await rt.read(paneId, 30) } catch { /* couldn't read the screen: typeIn looks again */ }
  }
  if (screen != null) {
    let left = draftIn(screen)
    // No input box: looked at again before it's taken as covered. A terminal on Windows (ConPTY)
    // hands over a repaint in pieces, so a read can land on the cleared screen before the box is
    // drawn again; held then, a message to a free agent waited, said "a menu or dialog is open".
    // A screen with nothing on it is still being drawn: looked at for a while longer then (a busy
    // computer can take a moment over it), where something drawn without the box is held as before.
    for (const ms of [150, 300, 500, 1000]) {
      if (left !== null) break
      if (ms > 300 && plain(screen).trim()) break
      await sleep(ms)
      try { screen = await rt.read(paneId, 30) } catch { break }
      left = draftIn(screen)
    }
    // Pasting while a panel or menu covers the box loses the message, so hold it instead.
    if (left === null) throw new NotAtPrompt(coverName(screen))
    if (left && keep && !ours(left, text)) throw new NotAtPrompt(DRAFT)
    if (left) {
      if (!(await clearBox(rt, paneId, left))) throw new Error(`The agent's input box already has text in it ("${left.slice(0, 80)}") and it couldn't be cleared. Clear it in the Terminal tab, then send again.`)
      cleared = left
    }
  }
  // Codex: keys typed in its Terminal tab and left there (a "1" meant for a menu) would start the
  // message. Cleared with Backspace: Ctrl+C would also stop a turn that's running. No box found
  // (something covers it): sent as before. Each time, it's looked at until it's drawn empty, as
  // clearBox does: a busy computer can take a while over it (300 ms, and Send again said the box
  // couldn't be cleared, though it was being).
  if (agent?.kind === 'codex') {
    try {
      for (let i = 0; i < 2; i++) {
        const left = codexBox(await rt.read(paneId, 40))
        if (!left) break
        if (keep && !ours(left, text)) throw new NotAtPrompt(DRAFT)
        cleared = cleared || left
        await rt.input(paneId, [{ keys: Array(Math.min(left.length + 2, 2000)).fill('backspace') }])
        for (let waited = 0; waited < 2000; waited += 100) {
          await sleep(100)
          if (!codexBox(await rt.read(paneId, 40))) break
        }
      }
    } catch (e) { if (e.code === 'not_at_prompt') throw e /* else couldn't read the screen: typeIn looks again */ }
    if (cleared && codexBox(await rt.read(paneId, 40).catch(() => ''))) throw new Error(`Codex's input box already has text in it ("${cleared.slice(0, 80)}") and it couldn't be cleared. Clear it in the Terminal tab, then send again.`)
  }
  if (cleared && ours(cleared, leftThere.get(paneId), true)) cleared = null
  // held: it waited for the agent, which may have ended as it started since. One whose box can't be
  // read is typed into blind, so its program is looked at right before. (Always, for one whose screen
  // says when its box is up: agents.js drawn.)
  if ((held || adapter(agent?.kind).drawn) && agent && !readsBox(agent.kind) && rt.agentUp) {
    const up = await rt.agentUp(paneId)
    if (up === 'gone') throw new AgentGone(adapter(agent.kind).label)
    if (up === 'starting') throw new NotAtPrompt('it\'s still starting')
  }
  return { ...(await typeIn(rt, paneId, text, agent, { before, ...(readsBox(agent?.kind) ? {} : { typed: typed && words, again, stopped: typed === true, logged }) })), cleared }
}

// Told of each message once it's typed in and sent, and when its Enter was pressed (entered).
// termchat.js keeps them, for Chat made from a terminal, and whosechat.js tells logs apart by them.
let typed = () => {}
export const onTyped = (fn) => { typed = fn }
const told = (paneId, text, agent, entered) => { try { typed(paneId, text, agent, entered) } catch { /* only told */ } }

// Readers of an agent's input box, by its submit.box (agents.js).
const BOX = { draft: draftIn, codex: codexBox }
const SHOW_MS = 4000 // for a pasted message to show in the box
const LEAVE_MS = 2000 // for it to leave once Enter is pressed

// Not taken: still in the box after Enter twice (left), or never shown in it.
export class AgentGone extends Error {
  constructor(name, why = 'has stopped') { super(`${name} ${why}, so this wasn't sent. Restart it, then send again.`); this.code = 'agent_gone' }
}
export class NotTaken extends Error {
  constructor(name, left) {
    super(left ? `${name} didn't take the message. It's still in its box: press Enter in the Terminal tab, or Send again.` : `${name} didn't take the message: it never showed up in its box. Send again, or type it in the Terminal tab.`)
    this.code = 'not_taken'
  }
}

// Typed in by a try that didn't send it, and not seen in its box: it may be there all the same, or gone in.
export class NotSent extends Error {
  constructor(name, stopped) {
    super(stopped ? `Bridge AI stopped as this was going to ${name}, so it may have it. Look in its Chat and its Terminal tab, and send it again if it isn't there.` : `This was typed in to ${name}, but something came up before it was sent. Look in the Terminal tab: if it's still in the box, press Enter there. If it isn't, send it again.`)
    this.code = 'not_sent'
  }
}

// What a try left in a box, by terminal. In one that can't be read, while it's seen to be there, a message that
// isn't it (that one taken back since, or changed) waits, or they'd go as one; in one that can, it makes room as
// any draft does, and isn't given back as if it were one.
const leftThere = new Map()

// Why a message to one whose box can't be read waits, by its screen; null: it goes. One reader for the queue's look
// and for the ones right before it's typed in and before its Enter. text: its words, where they're in already.
export function waitsFor(kind, screen, text = null) {
  if (screen == null) return 'its screen can\'t be read just now'
  if (asking(kind, screen, text)) return text ? 'a question came up for your answer' : WAITS
  return asksNow(screen, text) ? MAY : null
}
// Where it stopped, for whoever holds it: what was typed in and has no Enter yet.
const leftIn = (e, text) => Object.assign(e, { typed: text })
// (Not pasted at all, or not known: runtime/herdr.js maybe.)
const refused = (e, text) => (e.code === 'agent_blocked' ? new NotAtPrompt(WAITS) : e.maybe ? leftIn(e, text) : e)
// The Enter a message goes with, on a screen that may take it: free(screen) says so, or throws, or (false)
// has it looked at again a moment later. What an agent draws between that look and the Enter would be
// answered by it, so the Enter goes only while nothing has come from it since, as its terminal has it
// (runtime/builtin.js press); else it's looked at again. When it went. (What's left: a question drawn in the
// moment the Enter is on its way through the terminal, which nothing on this side can see. Through herdr,
// which has no such Enter, the time since the look too.) One that never stops printing: held, where its box can
// be read; else (anyway) it gets the Enter on the last look, which showed no question.
const PRESS_MS = 3000 // for a moment with nothing new on its screen
const ECHO_MS = 1000 // for what was pasted to be drawn
async function enterOn(rt, paneId, free, { lines = 60, anyway = false } = {}) {
  if (!rt.press) {
    while (!(await free(await rt.read(paneId, lines).catch(() => null)))) await sleep(100)
    const entered = Date.now()
    await rt.input(paneId, [{ keys: ['enter'] }])
    return entered
  }
  for (let until = 0; ;) {
    const { screen, got } = await rt.look(paneId, lines).catch(() => ({ screen: null }))
    if (!(await free(screen))) { await sleep(100); continue }
    const entered = Date.now()
    if (await rt.press(paneId, got)) return entered
    until ||= entered + PRESS_MS
    if (Date.now() > until) {
      if (!anyway) throw new NotAtPrompt('its screen keeps changing')
      await rt.input(paneId, [{ keys: ['enter'] }])
      return entered
    }
    await sleep(5)
  }
}
const GONE = new Error('It isn\'t in the box any more')
// Asked right before an Enter that isn't Bridge AI's (a key in its terminal, a button in Chat), which sends
// what a try left in its box (words). null where they aren't seen there; else what says, once they've left
// the box, that they went, so they don't go twice (false: the Enter went to something else).
export async function leftInBox(rt, paneId, agent, words) {
  const kind = agent?.kind
  const there = async () => {
    const s = await rt.read(paneId, 60).catch(() => null)
    if (!readsBox(kind)) return s == null ? null : boxHas(kind, s, words)
    const left = inBox(kind, s)
    return left === null ? null : ours(left, words, true)
  }
  if (!(await there())) return null
  return async () => {
    const at = Date.now()
    for (let waited = 0; waited < 2500; waited += 100) {
      await sleep(100)
      if ((await there()) !== false) continue
      told(paneId, words, agent, at)
      return true
    }
    return false
  }
}
// Typed in and sent, whatever its screen shows: Send Anyway. One typed in before (words) gets its Enter alone,
// where it's seen to be there and nothing else; where it isn't, it's yours to look at.
async function typeAnyway(rt, paneId, text, agent, words, before) {
  const kind = agent?.kind, how = adapter(kind).submit || {}
  if (words) {
    const s = await rt.read(paneId, 60).catch(() => null)
    const there = readsBox(kind) ? ours(inBox(kind, s), words, true) : boxIs(kind, s, words)
    if (!there) throw Object.assign(new Error(`It's typed in to ${adapter(kind).label} already, and goes once what's on its screen is answered. Look in the Terminal tab.`), { status: 409, code: 'typed' })
  } else {
    before?.()
    // (herdr's own way in turns down an agent that waits: typed as keys there.)
    await (rt.pressesEnter?.(paneId) ? rt.input(paneId, [{ text, paste: true }]) : rt.prompt(paneId, text, { ...how, enter: false })).catch((e) => { throw refused(e, text) })
  }
  await sleep(how.enterAfter ?? 120)
  const entered = Date.now()
  await rt.input(paneId, [{ keys: ['enter'] }]).catch((e) => { throw leftIn(e, words || text) })
  told(paneId, words || text, agent, entered)
  return { ok: true, cleared: null }
}

// The message typed in and sent the way its agent takes one (agents.js submit). With a box Bridge
// can read, it's looked at after Enter until the message has gone. Still there, Enter once more (it
// came while the agent counted it part of the paste); still there then, NotTaken. With shown, Enter
// waits until the message shows in the box (sooner, the agent can take it as part of the paste), and
// isn't pressed when the box stayed empty: the paste went nowhere, or to whatever opened over the
// box, which Enter would answer. { taken: true } once it's seen in the box and then leaving it. With no
// reader, it's only seen that no question is up, and no more is said. tell: false: not told of (onTyped).
// there: it's in the box already, and gets its Enter. typed, again, stopped, logged: as in promptSafe, for one
// whose box can't be read (typed: its words). An error once it's typed in says so (typed).
export async function typeIn(rt, paneId, text, agent, { tell = true, there = false, typed = null, again = false, stopped = false, logged = null, before = null } = {}) {
  // An agent whose box Bridge AI can read (Claude Code's, Codex's): typed into only while its box
  // shows. Whatever covers it (an approval, a question, its own list) would take the paste, and
  // Enter would answer it ("Yes, proceed"), so it's held instead (NotAtPrompt: the queue sends it
  // once the box is back). Looked at a few times first: a repaint can come in pieces.
  if (readsBox(agent?.kind) && !(await boxShows(rt, paneId, agent.kind))) throw new NotAtPrompt('its input box isn\'t showing')
  const how = adapter(agent?.kind).submit || {}
  const read = BOX[how.box]
  const look = async () => { try { return read(await rt.read(paneId, 40)) } catch { return null } }
  // One whose box can't be read: looked at right before it's pasted, and again right before Enter,
  // which a question that came up meanwhile would take as its answer. Then it's held, typed in as it is.
  if (!read) {
    const kind = agent?.kind
    const words = typed || text
    const s = await rt.read(paneId, 60).catch(() => null)
    const why = waitsFor(kind, s, typed)
    if (why) throw new NotAtPrompt(why)
    const had = leftThere.get(paneId)
    if (had && had !== words) { if (boxHas(kind, s, had)) throw new NotAtPrompt(DRAFT); leftThere.delete(paneId) }
    // Typed in before: seen to be there, and nothing else with it, it gets its Enter.
    const only = !!typed && boxIs(kind, s, typed)
    if (typed && !only) {
      if (await logged?.(typed)) return { ok: true, taken: true }
      if (!again || boxHas(kind, s, typed)) throw new NotSent(adapter(kind).label, stopped)
    }
    const said = only ? typed : text
    let entered = Date.now()
    if (!only) before?.()
    // (herdr types it and presses Enter itself, and turns down an agent that waits: herdr.js prompt.)
    const r = only ? null : await rt.prompt(paneId, text, { ...how, enter: !!rt.pressesEnter?.(paneId) }).catch((e) => { throw refused(e, text) })
    if (!r?.entered) {
      if (!only) await sleep(how.enterAfter ?? 120)
      try {
        entered = await enterOn(rt, paneId, (x) => { const w = waitsFor(kind, x, said); if (w) throw new NotAtPrompt(w); return true }, { anyway: true })
      } catch (e) { leftThere.set(paneId, said); throw leftIn(e, said) }
    }
    leftThere.delete(paneId)
    if (tell) told(paneId, said, agent, entered)
    return { ok: true }
  }
  const name = adapter(agent.kind).label
  if (!there) before?.()
  const at = Date.now()
  let entered = at // (before its Enter, never after: its log can have it at once)
  // (herdr presses Enter itself, and turns down an agent that waits, but for one with shown: herdr.js prompt.)
  const r = there ? null : await rt.prompt(paneId, text, { ...how, enter: !how.shown && !!rt.pressesEnter?.(paneId) }).catch((e) => { throw refused(e, text) })
  try { const out = await sendIt(); leftThere.delete(paneId); return out } catch (e) { leftThere.set(paneId, text); throw leftIn(e, text) }
  async function sendIt() {
    let seen = null
    if (!r?.entered) {
      if (how.shown) {
        while (Date.now() - at < SHOW_MS && !(seen = await look())) await sleep(60)
        if (seen === '') throw new NotTaken(name, false)
        // Covered since it was pasted (an approval, a question): what covers it took the paste, and
        // Enter would answer it. Held, never pressed.
        if (seen === null) throw new NotAtPrompt('its input box isn\'t showing')
      }
      await sleep(Math.max(0, (how.enterAfter ?? 120) - (Date.now() - at)))
      // Looked at once more just before Enter: one that came up in that wait would take it. (Longer than
      // before it's pasted: it's in the box by now, and a repaint in pieces isn't something over it.)
      const since = Date.now()
      entered = await enterOn(rt, paneId, (s) => {
        // (Empty: what was pasted isn't drawn yet, and an Enter now would wait behind it, for whatever is up
        // by the time it's read. One that hasn't drawn it for this long gets it all the same.)
        const has = s == null ? null : read(s)
        if (has || (has === '' && Date.now() - at > ECHO_MS)) return true
        if (Date.now() - since > 2000) throw new NotAtPrompt('its input box isn\'t showing')
        return false
      }, { lines: 40 })
    }
    for (let again = false; ; again = true) {
      // Gone: the box empty, or covered a while by what the message opened (a command's panel; a
      // moment's gap is a repaint in pieces, as on Windows).
      let left = null
      for (let until = Date.now() + LEAVE_MS, covered = 0; Date.now() < until; await sleep(100)) {
        left = await look()
        covered = left === null ? covered || Date.now() : 0
        if (left === '' || (covered && Date.now() - covered >= 600)) break
      }
      if (!left) { if (tell) told(paneId, text, agent, entered); return seen ? { ok: true, taken: true } : { ok: true } }
      if (again) throw new NotTaken(name, true)
      // (Once more only while it's still there: what may have come up over it since isn't answered by it.)
      await enterOn(rt, paneId, (s) => { if (s != null && read(s)) return true; throw GONE }, { lines: 40 }).catch((e) => { if (e !== GONE) throw e.code === 'not_at_prompt' ? new NotTaken(name, true) : e })
    }
  }
}

// Whether Bridge AI can read this kind of agent's input box (agents.js submit.box), and whether it
// shows now (looked at again a moment later before it's taken as covered).
export const readsBox = (kind) => !!BOX[adapter(kind).submit?.box]
// What's in this kind's box, of a screen already read: '' when it's empty, null when it isn't showing
// or can't be read.
export const inBox = (kind, ansi) => { try { return readsBox(kind) ? BOX[adapter(kind).submit.box](ansi) : null } catch { return null } }
// Its box emptied of what a program typed there (index.js clearStray): what shows, and what isn't drawn
// yet, n characters of it, since what's typed is taken in order. empty: whether it's known to be. had:
// what showed, for the app to give back.
export async function emptied(rt, paneId, kind, n = 0) {
  const look = async () => inBox(kind, await rt.read(paneId, 40))
  let left = await look()
  const had = left || ''
  for (let took = 0; left !== null && took < 80000;) {
    const keys = Math.min(Math.max(n - took, left.length) + 4, 20000)
    await rt.input(paneId, [{ keys: Array(keys).fill('backspace') }])
    took += keys
    for (let waited = 0; waited < 2500 && (left || waited < 700); waited += 100) {
      await sleep(100)
      if ((left = await look()) === null) break
    }
    if (left === '' && took > n) return { empty: true, had }
  }
  return { empty: false, had }
}
// The same, of a screen already read (with its colours): its box is up, so what's above it is what
// the agent said, not something waiting on you. A dialog or a menu is drawn in the box's place.
export const boxUp = (kind, ansi) => { try { return readsBox(kind) && BOX[adapter(kind).submit.box](ansi) !== null } catch { return false } }
async function boxShows(rt, paneId, kind, waits = [0, 150, 300]) {
  const read = BOX[adapter(kind).submit?.box]
  for (const ms of waits) {
    if (ms) await sleep(ms)
    try { if (read(await rt.read(paneId, 40)) !== null) return true } catch { /* not read: looked at again */ }
  }
  return false
}
