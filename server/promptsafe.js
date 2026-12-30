// Sending a message to an agent pastes it into the agent's input box and presses Enter.
// If something is already sitting in that box (a stray keystroke from the Terminal tab, a
// half-typed draft), the two would merge into one message. So look first, and clear it. Then, for
// an agent whose box Bridge can read (agents.js submit.box), look again: the message shows there
// before Enter goes, and leaves once Enter has taken it. When it doesn't, that's said, never that
// it went.
import { adapter, caps } from './agents.js'
import { isLocal } from './localhome.js'
import { stateOf } from './localgate.js'
import { asking, mayAsk, wentIn, boxHas, sameStill } from './asking.js'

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
// One whose screen may be asking, in a shape Bridge AI doesn't know for sure (asking.js mayAsk), or that
// didn't show what was typed in, as a menu doesn't (wentIn): held too, till its screen says something else, or
// you send it anyway. (After a while you're told: queue.js stuck.)
export const MAY = 'it may be asking you something'
export const atQuestion = (agent) => !agent?.takes && (agent?.asking ? agent.asking.status : agent?.status) === 'blocked'

// Every agent is looked at before anything is typed in: its input box where Bridge AI can read it
// (caps.inputBox), else whether a question is up (asking.js). One that waits on an answer, or whose
// screen can't be read, gets nothing: its Enter could be a yes.
// keep: what's already typed in the box is never cleared to make room (a model menu's pick, which
// isn't worth anyone's half-typed message): held instead (NotAtPrompt).
const DRAFT = 'there\'s something typed in its box'
// (What's there is this very text, left by a try that something covered before its Enter: cleared.)
const ours = (left, text) => left.trim() === String(text).trim()
// anyway: Send Anyway, yours in Chat: typed in and sent, whatever its screen shows.
export async function promptSafe(rt, paneId, text, agent, { keep = false, held = false, anyway = false } = {}) {
  // (Its program gone, its terminal back at a shell: nothing is typed there, which would run it.)
  if (agent && await rt.agentGone?.(paneId)) throw new AgentGone(adapter(agent.kind).label)
  // (On a model of this computer's, with no way to it any more: localagents.js cutOff.)
  if (isLocal(agent?.accountId) && !stateOf(paneId)) throw new AgentGone(adapter(agent.kind).label, 'has to be started again')
  if (anyway) return typeAnyway(rt, paneId, text, agent)
  let cleared = null
  let screen = null
  if (atQuestion(agent)) throw new NotAtPrompt(WAITS)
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
  // held: it waited for the agent, which may have ended as it started since. One whose box can't be
  // read is typed into blind, so its program is looked at right before. (Always, for one whose screen
  // says when its box is up: agents.js drawn.)
  if ((held || adapter(agent?.kind).drawn) && agent && !readsBox(agent.kind) && rt.agentUp) {
    const up = await rt.agentUp(paneId)
    if (up === 'gone') throw new AgentGone(adapter(agent.kind).label)
    if (up === 'starting') throw new NotAtPrompt('it\'s still starting')
  }
  return { ...(await typeIn(rt, paneId, text, agent)), cleared }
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

// What a held try left in a box that can't be read, by terminal: { text, agent, at: when an Enter that
// wasn't Bridge AI's was pressed on it, unseen: its screen, where it never showed there, tries: how often it
// didn't, last: when }. Those words are a message's, never a question of the agent's (leftText, for whoever
// reads its screen).
const over = new Map()
export const leftText = (paneId) => over.get(paneId)?.text || null
// The same to keep with the messages that wait (queue.js), and known again from there after Bridge AI started
// again, its agent having run on in its terminal.
export const leftOf = (paneId) => { const x = over.get(paneId); return x && !x.at ? { text: x.text, ...(x.unseen == null ? {} : { unseen: true }) } : null }
export function leftBefore(paneId, { text, unseen }, agent) { if (!over.has(paneId)) over.set(paneId, { text, agent, ...(unseen ? { unseen: '', tries: 1, last: 0 } : {}) }) }
// Why a message to one whose box can't be read waits, by its screen; null: it goes. One reader for the queue's
// look and for the one right before it's typed in. text: the message.
export function holds(paneId, kind, screen, text = null, pastes = false) {
  if (screen == null) return 'its screen can\'t be read just now'
  const had = over.get(paneId)
  // (Its own words, left there by a try from before a restart, say.)
  const mine = had && had.unseen == null ? had.text : text && boxHas(kind, screen, text) ? text : null
  if (asking(kind, screen, mine)) return WAITS
  if (mayAsk(kind, screen, mine, { pastes: asPaste(kind, text, pastes) })) return MAY
  // (It didn't show what was typed in: not typed in again while its screen says the same, nor, after a few
  // times, more than now and then.)
  if (had?.unseen != null && (sameStill(had.unseen, screen) || Date.now() - had.last < Math.min(5 * 60_000, had.tries < 3 ? 0 : 15_000 * 2 ** (had.tries - 3)))) return MAY
  return null
}
// Whether a message goes in as one paste, whole: a menu takes keys, not that, so typing it in there does nothing.
// (Not one of a letter or two, which a program can take for keys all the same.)
const asPaste = (kind, text, pastes) => String(text || '').trim().length > 2 && !!(pastes || adapter(kind).submit?.bracketed)
// The same for the look right before its Enter, with it typed in. before: its screen before that.
function asksNothing(kind, s, text, before) {
  if (s == null) throw new NotAtPrompt('its screen can\'t be read just now')
  if (asking(kind, s, text, before)) throw new NotAtPrompt('a question came up for your answer')
  // (What's typed can open a list of its own over its box, of commands or files.)
  if (!OPENS.test(text) && mayAsk(kind, s, text, { before })) throw new NotAtPrompt(MAY)
}
const OPENS = /^\s*[/!#$]|(?:^|\s)@/
// The Enter a message goes with, on a screen that may take it: free(screen) says so, or throws, or (false)
// has it looked at again a moment later. What an agent draws between that look and the Enter would be
// answered by it, so the Enter goes only while nothing has come from it since, as its terminal has it
// (runtime/builtin.js press); else it's looked at again. When it went. (What's left: a question drawn in the
// moment the Enter is on its way through the terminal, which nothing on this side can see. Through herdr,
// which has no such Enter, the time since the look too.)
const PRESS_MS = 3000 // for a moment with nothing new on its screen
const ECHO_MS = 1000 // for what was pasted to be drawn
const LOOK_MS = 40 // between two looks at whether it is
async function enterOn(rt, paneId, free, lines = 60) {
  if (!rt.press) {
    while (!(await free(await rt.read(paneId, lines).catch(() => null)))) await sleep(LOOK_MS)
    const entered = Date.now()
    await rt.input(paneId, [{ keys: ['enter'] }])
    return entered
  }
  for (let until = 0; ;) {
    const { screen, got } = await rt.look(paneId, lines).catch(() => ({ screen: null }))
    if (!(await free(screen))) { await sleep(LOOK_MS); continue }
    const entered = Date.now()
    if (await rt.press(paneId, got)) return entered
    until ||= entered + PRESS_MS
    if (Date.now() > until) throw new NotAtPrompt('its screen keeps changing')
    await sleep(5)
  }
}
const GONE = new Error('It isn\'t in the box any more')
// Asked right before an Enter that isn't Bridge AI's (a key in its terminal, a button in Chat), which sends
// what a held try left in its box. null where nothing's there; else what gives the message once it has left
// the box, so it doesn't go twice, or null if the Enter went to something else and it's still there.
export async function leftInBox(rt, paneId) {
  const left = over.get(paneId)
  if (!left) return null
  const there = async () => { try { return boxHas(left.agent?.kind, await rt.read(paneId, 60), left.text) } catch { return null } }
  if (!(await there())) return null
  return async () => {
    left.at = Date.now()
    for (let waited = 0; waited < 2500 && over.get(paneId) === left; waited += 100) {
      await sleep(100)
      if ((await there()) !== false || over.get(paneId) !== left) continue
      over.delete(paneId)
      told(paneId, left.text, left.agent, left.at)
      return left.text
    }
    return null
  }
}
// What's typed in a box that can't be read, taken out with Backspace, and looked at until it's gone (a long one
// takes a moment). Its screen then.
async function takenOut(rt, paneId, kind, text, screen) {
  await rt.input(paneId, [{ keys: Array(Math.min(Array.from(text).length + 4, 20000)).fill('backspace') }])
  let s = null
  for (let waited = 0; waited < 1500; waited += 100) { await sleep(100); s = await screen(); if (s != null && !boxHas(kind, s, text)) break }
  return s
}
// Typed in and sent, whatever its screen shows: Send Anyway.
async function typeAnyway(rt, paneId, text, agent) {
  const how = adapter(agent?.kind).submit || {}
  const mine = over.get(paneId)?.text || text, screen = () => rt.read(paneId, 60).catch(() => null)
  over.delete(paneId)
  if (!readsBox(agent?.kind) && boxHas(agent?.kind, await screen(), mine)) await takenOut(rt, paneId, agent?.kind, mine, screen)
  // (herdr's own way in turns down an agent that waits: typed as keys there.)
  if (rt.pressesEnter?.(paneId)) await rt.input(paneId, [{ text, paste: true }])
  else await rt.prompt(paneId, text, { ...how, enter: false })
  await sleep(how.enterAfter ?? 120)
  const entered = Date.now()
  await rt.input(paneId, [{ keys: ['enter'] }])
  told(paneId, text, agent, entered)
  return { ok: true, cleared: null }
}

// The message typed in and sent the way its agent takes one (agents.js submit). With a box Bridge
// can read, it's looked at after Enter until the message has gone. Still there, Enter once more (it
// came while the agent counted it part of the paste); still there then, NotTaken. With shown, Enter
// waits until the message shows in the box (sooner, the agent can take it as part of the paste), and
// isn't pressed when the box stayed empty: the paste went nowhere, or to whatever opened over the
// box, which Enter would answer. { taken: true } once it's seen in the box and then leaving it. With no
// reader, it's only seen that no question is up, and no more is said. tell: false: not told of (onTyped).
export async function typeIn(rt, paneId, text, agent, { tell = true } = {}) {
  // An agent whose box Bridge AI can read (Claude Code's, Codex's): typed into only while its box
  // shows. Whatever covers it (an approval, a question, its own list) would take the paste, and
  // Enter would answer it ("Yes, proceed"), so it's held instead (NotAtPrompt: the queue sends it
  // once the box is back). Looked at a few times first: a repaint can come in pieces.
  if (readsBox(agent?.kind) && !(await boxShows(rt, paneId, agent.kind))) throw new NotAtPrompt('its input box isn\'t showing')
  const how = adapter(agent?.kind).submit || {}
  const read = BOX[how.box]
  const look = async () => { try { return read(await rt.read(paneId, 40)) } catch { return null } }
  // One whose box can't be read: looked at right before it's pasted, and again right before Enter,
  // which a question that came up meanwhile would take as its answer, and one that was up and looks like
  // none Bridge AI knows. Then it's held, and what was pasted is taken out of its box again before the
  // next message (over).
  if (!read) {
    const kind = agent?.kind
    const screen = () => rt.read(paneId, 60).catch(() => null)
    // (Looked at again before it's held as one that may ask: a repaint comes in pieces, as on Windows.)
    let shows, why
    for (const ms of [0, 150, 300]) { if (ms) await sleep(ms); shows = await screen(); why = holds(paneId, kind, shows, text, !!rt.pastes?.(paneId)); if (why !== MAY || over.get(paneId)?.unseen != null) break }
    if (why) throw new NotAtPrompt(why)
    // What a held try left there is taken out first, or it would go in twice.
    const had = over.get(paneId), mine = had?.text || text
    if (had || boxHas(kind, shows, text)) {
      over.delete(paneId)
      // (An Enter of yours sent it from there meanwhile: leftInBox.)
      if (had?.at && had.text === text && boxHas(kind, shows, text) === false) { told(paneId, text, agent, had.at); return { ok: true, taken: true } }
      // (Never shown there: nothing to take out, and no keys for what may be a menu.)
      if (had?.unseen == null || boxHas(kind, shows, mine)) {
        shows = await takenOut(rt, paneId, kind, mine, screen) ?? shows
        // (Still there: it can't be emptied. Another message isn't put behind it.)
        if (boxHas(kind, shows, mine)) { over.set(paneId, { text: mine, agent }); throw new NotAtPrompt(DRAFT) }
      }
    }
    let entered = Date.now()
    // (herdr types it and presses Enter itself, and turns down an agent that waits: herdr.js prompt.)
    const r = await rt.prompt(paneId, text, { ...how, enter: !!rt.pressesEnter?.(paneId) }).catch((e) => { throw e.code === 'agent_blocked' ? new NotAtPrompt(WAITS) : e })
    if (!r?.entered) {
      await sleep(how.enterAfter ?? 120)
      // Enter goes once the message shows in its box: a menu, in any language, takes no words, so there it
      // never does. Something else new in its box, and its box still there: its own way to draw it.
      const since = Date.now()
      let unseen = null
      const free = (s) => {
        asksNothing(kind, s, text, shows)
        const there = wentIn(kind, shows, s, text), waited = Date.now() - since
        if (there || (there === null && waited > ECHO_MS)) return true
        if (waited > SHOW_MS) { unseen = s; throw new NotAtPrompt(MAY) }
        return false
      }
      try { entered = await enterOn(rt, paneId, free) } catch (e) {
        over.set(paneId, { text, agent, unseen, tries: unseen == null ? 0 : (had?.tries || 0) + 1, last: Date.now() })
        throw e
      }
    }
    if (tell) told(paneId, text, agent, entered)
    return { ok: true }
  }
  const name = adapter(agent.kind).label
  const at = Date.now()
  let entered = at // (before its Enter, never after: its log can have it at once)
  // (herdr presses Enter itself, and turns down an agent that waits, but for one with shown: herdr.js prompt.)
  const r = await rt.prompt(paneId, text, { ...how, enter: !how.shown && !!rt.pressesEnter?.(paneId) })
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
    }, 40)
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
    await enterOn(rt, paneId, (s) => { if (s != null && read(s)) return true; throw GONE }, 40).catch((e) => { if (e !== GONE) throw e.code === 'not_at_prompt' ? new NotTaken(name, true) : e })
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
