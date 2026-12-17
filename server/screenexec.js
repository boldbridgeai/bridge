// Screen Pilot's lines, run on this computer's screen (shared/screenpilot.js is the language): one
// executor per session, for Screen Pilot (screenpilot.js) and for an agent given the screen with
// @screen (screenuse.js, its `computer` tool). Everything it sees and presses goes through remote.js's
// agent session (agentStill, agentLook, agentInput), so the guardrails there hold as they do for any
// agent: the screen locked, someone at the computer, Stop, the Bridge AI Screen helper's permissions.
//
//   runLines(lines)   each line in order: ✓ ran, ✗ failed (why) or skipped. The first to fail skips the
//                     rest and lets go of any key held (however the batch ends: a key-up never clicks).
//                     A mouse button is never held: each click and drag is one action the input
//                     helper does whole (down, moves, up), so a stop or someone at the computer comes
//                     between actions, never in one. A batch that would end with a key held is refused
//                     whole as it's read: nothing held carries over. A mode gates each by its risk, from the line,
//                     what's held, what was typed lately and the control under its point (its
//                     Accessibility title, through the helper: it names the step too), never from the
//                     model's words alone: Dry-run plans only; Safe asks Approve or Skip once for a batch
//                     that can change anything (looking, pointing, scrolling, waiting and drawing are
//                     free), and stops if the screen changed so a step would now do something riskier
//                     than what was approved; an agent's @screen gives the person a few seconds'
//                     countdown before a high-risk one (an Approve, when nobody's at the computer:
//                     remote.js); a blocked one never runs.
//   look()            the screenshot after a batch, once the part of the screen it touched has
//                     settled (opendive's way: small grey pictures of that part, ~90 ms apart, until two
//                     barely differ, at most about a second), with the context header: the time, what's
//                     held, what ran, the displays.
// Limits by app (shared/screenpilot.js appLimit, the person's choices from server/applimits.js: apps):
// a line in an app set to Never, or one that clicks or types in a View Only one, is refused, said in
// the box's step and on the screen (the companion's note); a look with an app set to Never in front
// sends the model neither the picture nor its controls (never: that app).
// Drawings, say and confirm's countdown go to the companion on this computer (remote.js
// agentCompanion: the desktop app draws them over the screen, left out of every capture) and to the
// person's Screen Pilot and phone.
import crypto from 'node:crypto'
import { parseLine, classifyAction, shouldGateAction, describeCommand, contextHeader, regionAround, lookChange, normalizeKeyCombo, isAddressBar, heldAtEnd, typedAdd, typedBack, budgetOf, pressedText, mono, numberElements, elementsText, roleWord, TEXT_ROLES, appLimit, isTerminalField, FREE, ADDRESS_KEYS, HOLD_OVER } from '../shared/screenpilot.js'
import { KEYS, plainName } from '../shared/remote.js'

const SETTLE_MS = Number(process.env.BRIDGE_PILOT_SETTLE_MS) || 1000
const LOOK_EVERY_MS = 90
const LOOK_SIDE = 48
const QUIET = 0.6 // mean grey difference (0-255) under which the screen is taken as settled
const RAN_KEPT = 12
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms) })

const BUTTONS = { left: 0, middle: 1, right: 2 }
const MODS = { cmd: 'MetaLeft', command: 'MetaLeft', meta: 'MetaLeft', super: 'MetaLeft', win: 'MetaLeft', windows: 'MetaLeft', ctrl: 'ControlLeft', control: 'ControlLeft', alt: 'AltLeft', option: 'AltLeft', opt: 'AltLeft', shift: 'ShiftLeft' }
const NAMED = { enter: 'Enter', return: 'Enter', tab: 'Tab', space: 'Space', backspace: 'Backspace', delete: 'Delete', del: 'Delete', escape: 'Escape', esc: 'Escape', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', insert: 'Insert', capslock: 'CapsLock', minus: 'Minus', '-': 'Minus', equal: 'Equal', '=': 'Equal', '[': 'BracketLeft', ']': 'BracketRight', '\\': 'Backslash', ';': 'Semicolon', "'": 'Quote', '`': 'Backquote', ',': 'Comma', comma: 'Comma', '.': 'Period', period: 'Period', '/': 'Slash', slash: 'Slash' }
const fail = (why) => Object.assign(new Error(why), { line: true })

// "cmd+shift+t" as KeyboardEvent codes: the modifiers, then the key.
export function keyCodesOf(keys) {
  const parts = String(keys || '').trim().split(/\s*\+\s*/).filter(Boolean)
  const mods = []
  let key = null
  for (const raw of parts) {
    const k = raw.toLowerCase()
    const code = MODS[k] || NAMED[k] || (/^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : /^[0-9]$/.test(k) ? `Digit${k}` : /^f([1-9]|1[0-2])$/.test(k) ? k.toUpperCase() : null)
    if (!code || !Object.hasOwn(KEYS, code)) throw fail(`There's no key "${plainName(raw, 20)}": enter, tab, escape, up, pagedown, f5, a letter or a digit, with cmd, ctrl, alt or shift.`)
    if (MODS[k]) { if (!mods.includes(code)) mods.push(code) } else if (key) throw fail('One key at a time, with any of cmd, ctrl, alt and shift: press cmd+shift+t.')
    else key = code
  }
  if (!mods.length && !key) throw fail('Which key?')
  return [...mods, ...(key ? [key] : [])]
}
const press = (codes) => [...codes.map((code) => ({ t: 'key', code, down: true, gap: 10 })), ...[...codes].reverse().map((code) => ({ t: 'key', code, down: false, gap: 10 }))]
const textSteps = (s) => [...String(s).matchAll(/[\s\S]{1,24}/gu)].map((m) => ({ t: 'text', s: m[0], gap: 25 }))
// A click or a drag as the one action the input helper does whole: n clicks there; a drag from a to z
// in a third of a second. (gap: how long it takes there, so what comes next waits for it.)
export const clickStep = (p, b = 0, n = 1) => ({ t: 'click', b, n, x: p.x, y: p.y, gap: 60 + n * 110 })
export const dragStep = (a, z, b = 0) => ({ t: 'drag', b, x: a.x, y: a.y, x2: z.x, y2: z.y, gap: 420 })

// remote: remote.js's. sid: its agent session. mode: 'dry-run' | 'safe' | 'drive' | 'agent'.
// approve(step): Safe mode's Approve or Skip (true to go on). os: 'mac' | 'windows' | 'linux'.
// onLine(step): each line as it goes (the plan the person sees). screen: the display to start on.
// typed: shared with the session's other tools: { text, pieces } (what was typed lately, in order, and
// each line's piece with its letters and digits: budgetOf), approvedAt (the person's last approval),
// bar (the last keys, or a click, focused a browser's address bar), fieldKey and fieldTyped (the
// focused field, what was typed since it got focus).
// lookFirst: a point by the grid needs a screenshot taken since the screen last changed (Computer Use,
// whose turns may come with the list of controls alone; an agent's computer tool always gets one).
// speaking(): the person is speaking to it now (the box's mic): a high-risk step waits until they've
// finished, so nothing risky starts on half of what they're saying.
// What of an app set to Never a picture of a screen would show (Computer Use, an agent's computer and
// screenshot tools): null (nothing: go on), { front: true, app, name } (it's the app in front: nothing
// of the screen goes), { app, name } (a window of it is on that screen: no picture, the controls of
// the app in front still), or { unknown: true } (the windows on that screen couldn't be listed, so
// nothing goes: fail closed). The windows come from the capture helper's list (remote.js
// agentWindows: Screen Recording alone, no Accessibility), each with its app; the app in front from
// the focused control, asked twice, else known: the front window's controls just listed. Only asked
// while an app is set to Never.
export async function neverOnScreen(remote, sid, { screen = null, limits = null, known = null } = {}) {
  const wins = remote.agentWindows ? await remote.agentWindows(sid, { screen }).catch(() => null) : null
  let front = null
  if (remote.agentFocus) {
    for (let i = 0; i < 2 && !front; i++) {
      if (i) await sleep(250)
      front = (await remote.agentFocus(sid).catch(() => null))?.front || null
    }
  }
  front ||= known?.app || null
  const nameOf = (id) => (known?.app === id ? known.appName : null) || (Array.isArray(wins) ? wins.find((w) => w.bundle === id)?.app : null) || null
  if (front && appLimit(front, limits) === 'never') return { front: true, app: front, name: plainName(nameOf(front) || '', 40) || null }
  if (!Array.isArray(wins)) return { unknown: true }
  const hit = wins.find((w) => appLimit(w.bundle, limits) === 'never')
  // (On that screen and the app in front not known: it may be the one in front, so nothing goes.)
  return hit ? { app: hit.bundle, name: plainName(hit.app || '', 40) || null, ...(front ? {} : { front: true }) } : null
}

// apps: { ready() (the person's choices read, at the server's start), limits() (those choices by
// app), neverNames() (their names, for open APP), seen(app, name) (an app it came across, for
// Settings' list) }. Nothing runs or is looked at before they're read.
const NO_APPS = { limits: () => null, neverNames: () => [], seen: () => {} }
export function makeExecutor({ remote, sid, thisName = () => 'This computer', os = 'mac', mode = 'drive', approve = async () => false, onLine = () => {}, screen = null, typed = { text: '', pieces: [] }, lookFirst = false, speaking = () => false, apps = NO_APPS }) {
  const ex = {
    typed,
    mode,
    held: [], // { code, name }: the modifiers down now, in the order they went down
    focus: null, // { gx, gy }: where the pointer is, on the grid
    ran: [], // the lines that ran, newest last
    screen, // the display it looks at (a name or number, as remote.js takes it)
    last: null, // the latest screenshot: { w, h, screens, n }
    stale: true, // a display was picked since: a screenshot before pointing
    els: null, // the front window's controls as last listed (numberElements), by number
    wantLook: false, // the model wrote look: a screenshot with its next turn
    unseen: false, // the screen may have changed since the model last saw a screenshot of it
    sentHash: null, // the last screenshot shown, so the same one isn't sent twice
    warned: new Set(), // the apps (Finder, System Settings, a terminal) whose first step was seen
    noted: false, // a refusal is said on the screen (the companion's note) until the next step runs
  }
  const limits = () => { try { return apps.limits?.() || null } catch { return null } }
  const appsReady = () => Promise.resolve(apps.ready?.()).catch(() => {})
  const seen = (app, name) => { if (app) { try { apps.seen?.(app, name) } catch { /* only for the list */ } } }
  void thisName
  const cmdKey = os === 'mac' ? 'cmd' : 'ctrl'

  // (max: at most this size, for a provider's best resolution; the grid is over whichever was last.)
  async function still({ max = null } = {}) {
    const r = await remote.agentStill(sid, { screen: ex.screen, region: null, ...(max ? { max } : {}) })
    ex.last = { w: r.w, h: r.h, screens: r.screens || [], n: r.screen?.n || 1 }
    ex.stale = false
    return r
  }
  const toPx = (gx, gy) => ({ x: Math.round((gx / 1000) * (ex.last.w - 1)), y: Math.round((gy / 1000) * (ex.last.h - 1)) })
  async function sure() { if (!ex.last || ex.stale) await still() }

  // Steps into the screen, through remote.js: paused (someone here) or ended stops the batch.
  async function send(steps, at = null) {
    if (!steps.length) return
    // (Guide mode shows the person what to do: it never presses anything.)
    if (ex.mode === 'guide') throw fail('Guide mode doesn\'t press anything.')
    if (at && remote.agentCovered) { const why = remote.agentCovered(sid, at); if (why) throw fail(why) }
    let r
    try { r = await remote.agentInput(sid, steps) } catch (e) {
      // (Someone at the computer since its last look: remote.js wants a fresh one first. The same
      // screen, so the same points.)
      if (e.code !== 'noShot') throw e
      const before = ex.last
      await still()
      if (before && (before.w !== ex.last.w || before.h !== ex.last.h)) throw fail('The screen changed size: look again before pointing.')
      r = await remote.agentInput(sid, steps)
    }
    if (r?.secure) throw Object.assign(fail(`Paused: secure typing is on at the computer (a password field), so its keys can't be heard. Nothing ${r.partial ? 'more ' : ''}was pressed; it goes on once that's done.`), { paused: r.paused || 1000 })
    if (r?.paused != null) throw Object.assign(fail(`Paused: someone at the computer is using the mouse or keyboard, so nothing ${r.partial ? 'more ' : ''}was pressed.`), { paused: r.paused })
    if (r?.refused) throw fail('Not typed: that\'s a password field (secure typing is on). Ask the person to type it themselves.')
    if (r?.ended) throw Object.assign(fail('The screen was taken back: Stop, or Remote Access changed.'), { ended: true })
  }
  // Let go of the keys held: the line's own release, a failure, a stop, a batch ending however it
  // ends. (A key-up never clicks.)
  async function letGo() {
    if (!ex.held.length) return
    const steps = [...ex.held].reverse().map((h) => ({ t: 'key', code: h.code, down: false, gap: 10 }))
    ex.held = []
    try { await remote.agentInput(sid, steps) } catch { /* remote.js lets go of all of it as a session ends */ }
  }
  const heldNames = () => ex.held.map((h) => h.name)
  // Where a line presses (a click, a drag's start), on the grid. sim: Safe mode's look ahead, where the
  // pointer is as the lines before leave it.
  const pointOf = (c, sim = null) => {
    if (c.do === 'click') return c.here ? (sim ? sim.focus : ex.focus) : { gx: c.gx, gy: c.gy }
    if (c.do === 'drag') return c.from
    return null
  }
  // Where a scroll or a move of the pointer goes, on the grid (for the app there's limits).
  const pointAt = (c, sim = null) => {
    const f = sim ? sim.focus : ex.focus
    if (c.do === 'scroll') return c.here || c.gx == null ? f : { gx: c.gx, gy: c.gy }
    if (c.do === 'move') return c.by ? (f ? { gx: Math.max(0, Math.min(1000, f.gx + c.by.dx)), gy: Math.max(0, Math.min(1000, f.gy + c.by.dy)) } : null) : c.gx != null ? { gx: c.gx, gy: c.gy } : null
    return null
  }
  const anyNever = () => Object.values(limits() || {}).includes('never')
  // The control there (Accessibility, by the latest screenshot's pixels): { title, ax } (ax: what the
  // helper said), { unnamed } when it couldn't say in time, or null.
  async function titleAt(c, sim = null, g = pointOf(c, sim)) {
    if (!g || !remote.agentAxAt) return null
    await sure()
    const r = await remote.agentAxAt(sid, toPx(g.gx, g.gy)).catch(() => null)
    if (r?.timeout) return { unnamed: true }
    return r ? { title: r.title ? String(r.title).trim().slice(0, 80) : null, ax: r } : null
  }
  // ---------- the front window's controls, by number ----------
  // The list (remote.js agentElements, through the helper's Accessibility, frames in the latest still's
  // pixels), numbered as the model sees it. Null where there's none (no helper, another system, the
  // screen locked): then the model works from screenshots, as before.
  async function elements() {
    if (!remote.agentElements) { ex.els = null; return null }
    await sure()
    const r = await remote.agentElements(sid).catch(() => null)
    ex.els = r ? { ...numberElements(r, { w: ex.last.w, h: ex.last.h }), at: mono() } : null
    if (ex.els?.app) seen(ex.els.app, ex.els.appName)
    // (Frames on the grid too, so a look later at another size still compares.)
    if (ex.els) for (const e of [...ex.els.list, ...(ex.els.window ? [ex.els.window] : [])]) e.g = gridFrame(e.frame)
    return ex.els
  }
  const gridFrame = (f) => (f && ex.last ? { x: (f.x / ex.last.w) * 1000, y: (f.y / ex.last.h) * 1000, w: (f.width / ex.last.w) * 1000, h: (f.height / ex.last.h) * 1000 } : null)
  const near = (a, b) => !!a && !!b && Math.abs(a.x - b.x) <= 4 && Math.abs(a.y - b.y) <= 4 && Math.abs(a.w - b.w) <= 4 && Math.abs(a.h - b.h) <= 4
  const norm = (t) => String(t || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
  // Whether what Accessibility finds at a control's middle now is that control: one of what's there
  // (the control under the point, or what holds it) with its role, its frame and its name (a text
  // field's name may be its value, which typing changes: its role and frame do).
  function sameEl(e, ax) {
    const nameOk = (n) => TEXT_ROLES.has(e.role) || norm(n) === norm(e.name)
    if (Array.isArray(ax?.chain) && ax.chain.length) return ax.chain.some((c) => c.role === e.role && (!c.frame || near(gridFrame(c.frame), e.g)) && nameOk(c.name))
    return !!ax && ax.role === e.role && (!ax.frame || near(gridFrame(ax.frame), e.g)) && nameOk(ax.name ?? ax.title)
  }
  // A control by its number, found again now: { gx, gy, el, ax } (ax: what's at its middle now,
  // { unnamed } when Accessibility couldn't say in time), or why not (fail). #0 is the front window.
  async function target(n) {
    if (n === 0) { const w = ex.els?.window; return { gx: w?.gx ?? 500, gy: w?.gy ?? 500, el: { n: 0, role: 'AXWindow', name: w?.title || '' }, ax: null } }
    const e = ex.els?.list.find((x) => x.n === n)
    if (!e) throw fail(`There's no #${n} in the latest list of controls: use a number from the list as it is now.`)
    await sure()
    if (!remote.agentAxAt) return { gx: e.gx, gy: e.gy, el: e, ax: null }
    const ax = await remote.agentAxAt(sid, toPx(e.gx, e.gy)).catch(() => null)
    if (ax?.timeout) return { gx: e.gx, gy: e.gy, el: e, ax: { unnamed: true } }
    if (!sameEl(e, ax)) { ex.els.changed = true; throw Object.assign(fail(`#${n} (${roleWord(e.role)} "${e.name}") changed or is gone since it was listed, so it wasn't pressed. Here is the list as it is now.`), { changed: true }) }
    return { gx: e.gx, gy: e.gy, el: e, ax }
  }
  // A line with its controls found again: the same line with their points (and what's there), else
  // why not. (soft: Safe mode's look ahead, where a control that changed is shown as such, not thrown.)
  async function resolve(c, { soft = false } = {}) {
    const has = c.el != null || c.from?.el != null || c.to?.el != null
    if (!has) return c
    if (!ex.els) await elements()
    try {
      if (c.do === 'drag') {
        const a = c.from.el != null ? await target(c.from.el) : null
        const z = c.to.el != null ? await target(c.to.el) : null
        return { ...c, from: a ? { gx: a.gx, gy: a.gy } : c.from, to: z ? { gx: z.gx, gy: z.gy } : c.to, ...(a ? { role: a.el.role, elName: a.el.name, _ax: a.ax } : {}), ...(z ? { dropRole: z.el.role, dropName: z.el.name, _axTo: z.ax } : {}) }
      }
      const t = await target(c.el)
      return { ...c, gx: t.gx, gy: t.gy, norm: { x: t.gx, y: t.gy }, role: t.el.role, elName: t.el.name, _ax: t.ax, _field: TEXT_ROLES.has(t.el.role) ? { role: t.el.role, value: t.el.value, identifier: t.el.identifier, toolbar: t.el.toolbar, front: ex.els?.app || null, description: t.el.name } : null }
    } catch (e) {
      if (!soft || !e.changed) throw e
      const el = ex.els?.list.find((x) => x.n === (c.el ?? c.from?.el ?? c.to?.el))
      return { ...c, gx: el?.gx ?? 500, gy: el?.gy ?? 500, from: c.from?.el != null ? { gx: el?.gx ?? 500, gy: el?.gy ?? 500 } : c.from, to: c.to?.el != null ? { gx: el?.gx ?? 500, gy: el?.gy ?? 500 } : c.to, role: el?.role, elName: el?.name, _changed: true }
    }
  }

  // What the keys type in the keyboard layout in use (the helper's word, a batch at a time), else a
  // US layout's: { code: [plain, shifted] } or null.
  let layout = null
  async function layoutNow() {
    if (layout === null) layout = (remote.agentKeyChars ? await remote.agentKeyChars(sid).catch(() => null) : null) || false
    return layout || null
  }
  // What a line is classified with: what's held, typed lately, the address bar, the control there.
  // The focused control (Accessibility, through the helper), for typing: what it holds and where the
  // cursor is, whether it's an address bar, and what was typed since it got focus. Null where the
  // helper can't say (then the keys that focus a bar, and the typed stream, stand in).
  async function focusNow() {
    const f = remote.agentFocus ? await remote.agentFocus(sid).catch(() => null) : null
    if (!f) return null
    const key = [f.front, f.role, f.subrole, f.identifier, f.description, f.title].join('|')
    if (key !== ex.typed.fieldKey) { ex.typed.fieldKey = key; ex.typed.fieldTyped = '' }
    return f
  }
  // (And the budget: letters and digits typed lately, across fields, since the person last approved.)
  // (A key that types a character is typing: pressText, what it types.) (A drag, at both ends.)
  async function ctxOf(c, sim = null) {
    // (A control by its number: what's at its middle was read as it was found again.)
    const at = c._ax !== undefined ? (c._ax?.unnamed ? { unnamed: true } : c._ax ? { title: c._ax.title ? String(c._ax.title).trim().slice(0, 80) : null, ax: c._ax } : null) : await titleAt(c, sim)
    const drop = c.do === 'drag' ? (c._axTo !== undefined ? (c._axTo?.unnamed ? { unnamed: true } : c._axTo ? { title: c._axTo.title || null, ax: c._axTo } : null) : await titleAt(c, sim, c.to)) : null
    const t = sim ? sim.t : ex.typed
    const held = sim ? sim.held : heldNames()
    const keys = c.do === 'key' ? normalizeKeyCombo(c.keys, held) : ''
    const pressText = c.do === 'key' ? pressedText(c, held, await layoutNow()) : ''
    const typing = c.do === 'type' || !!pressText
    // (The focused field for anything that types or presses keys: what it holds, whether it's an
    // address bar, or a terminal inside another app, and the app in front.)
    const keyed = typing || ['key', 'hold', 'url'].includes(c.do)
    const field = keyed ? (sim && sim.field !== undefined ? sim.field : await focusNow()) : null
    // (The app it acts in, for its limits: under its point, else the one in front. Scrolling and moving
    // the pointer are looked at too while an app is set to Never.)
    const pointed = ['click', 'drag', 'scroll', 'move'].includes(c.do)
    const scrolled = (c.do === 'scroll' || c.do === 'move') && c._ax === undefined && anyNever() ? await titleAt(c, sim, pointAt(c, sim)) : null
    const under = scrolled || at
    // (The controls listed stand in for the app in front only when listed since the last step that
    // touched the screen: else, as the focus look didn't answer, it isn't known.)
    const listedSince = !!ex.els && (ex.els.at || 0) >= (ex.touchedAt || 0) && !(sim && sim.touched)
    const inFront = !pointed && keyed ? field?.front || (sim ? null : (await focusNow())?.front) || (listedSince ? ex.els?.app : null) || null : null
    const app = pointed ? under?.ax?.app || null : inFront
    const appName = pointed ? under?.ax?.appName || null : inFront && inFront === ex.els?.app ? ex.els.appName : null
    // (Typing or keys on a Mac with the app in front not known: asked first, never taken as plain.)
    const frontUnknown = !pointed && keyed && os === 'mac' && !!remote.agentFocus && !inFront
    // (A focus look cut short: what the field is, a terminal say, isn't known either.)
    const fieldUnknown = !pointed && keyed && os === 'mac' && !!field?.timeout
    seen(app, appName)
    // (An address bar: the field says so, or the keys, or a click, put the focus there.)
    const bar = (field ? isAddressBar(field) : false) || (sim ? sim.bar : !!ex.typed.bar)
    // (A drag: each end named by its control, else by its app, "Finder" or the window's.)
    // (A control by its number: its own name first, and what the point says where that differs; both
    // judged. One that changed since it was listed, in Safe mode's look ahead: high, and not pressed.)
    const hit = at?.title || (c.do === 'drag' ? at?.ax?.appName : null) || null
    const title = c.elName || hit
    const title2 = c.elName && hit && norm(hit) !== norm(c.elName) ? hit : null
    const dropHit = drop?.title || drop?.ax?.appName || null
    const dropTitle = c.dropName || dropHit
    let neverNames = []
    try { neverNames = c.do === 'open' ? apps.neverNames?.() || [] : [] } catch { /* none */ }
    return { app, appName, limits: limits(), neverNames, warned: !!app && (sim ? sim.warned : ex.warned).has(app), held, typed: t.text || '', budget: budgetOf(t), pressText, addressBar: bar, field: typing ? field : null, fieldTyped: field ? ex.typed.fieldTyped || '' : t.text || '', front: field?.front || inFront || null, frontUnknown, fieldUnknown, terminal: keyed && isTerminalField(field), title, title2, role: c.role || at?.ax?.role || null, unnamed: !!at?.unnamed, changed: !!c._changed, ax: at?.ax || null, dropTitle, dropUnnamed: !!drop?.unnamed, fromApp: at?.ax?.app || null, dropApp: drop?.ax?.app || null, dropAppName: drop?.ax?.appName || null }
  }
  // A line with its control's own title beside the model's words (both judged; ours shown, its quoted),
  // and a drag's drop target.
  const named = (c, title, dropTitle = null) => (title || dropTitle ? { ...c, ...(title ? { title } : {}), ...(dropTitle ? { dropTitle } : {}) } : c)
  // (What a line is judged by: classifyAction, with a control by number that's for typing into, and one
  // that changed since it was listed.)
  function judge(c, ctx) {
    if (c.forType && (ctx.role === 'AXSecureTextField' || ctx.ax?.subrole === 'AXSecureTextField')) return { risk: 'blocked', reason: 'That\'s a password field: Computer Use never types into one.' }
    const cls = classifyAction(c, ctx)
    return ctx.changed ? { risk: cls.risk === 'blocked' ? 'blocked' : 'high', reason: 'That control changed since it was listed: it isn\'t pressed unless it\'s back as it was.' } : cls
  }
  // After a countdown or an Approve: whether what the step is about is still what the person was shown
  // (the control at its point, or by its number, its name, role and app; the app in front for keys
  // and typing), and still allowed. Why not, or null.
  async function movedSince(raw, c0, ctx0) {
    if (['say', 'done', 'wait', 'draw', 'annotate', 'clear', 'confirm', 'display', 'look', 'open'].includes(c0.do)) return null
    let rc
    try { rc = await resolve(raw) } catch (e) { return e.line ? e.message : 'That control couldn\'t be found again, so it wasn\'t pressed.' }
    const ctx = await ctxOf(rc)
    const pointed = ['click', 'drag', 'scroll', 'move'].includes(c0.do)
    const was = (x) => [norm(x.title), x.role || '', x.app || '', norm(x.dropTitle), x.dropApp || ''].join('|')
    if (pointed && was(ctx) !== was(ctx0)) return `What's there changed while it waited for you${ctx.title ? ` (it says "${String(ctx.title).slice(0, 60)}" now)` : ''}, so it wasn't pressed. Look again.`
    if (!pointed && (ctx.front || ctx.app || '') !== (ctx0.front || ctx0.app || '')) return 'The app in front changed while it waited for you, so nothing was typed or pressed. Look again.'
    const cls = judge(named(rc, ctx.title, ctx.dropTitle), ctx)
    return cls.risk === 'blocked' ? `Not done: ${cls.reason}` : null
  }
  // A click there puts the focus in a browser's address bar: a text field in its toolbar.
  const barAt = (ax) => !!ax && isAddressBar({ role: ax.role, identifier: ax.identifier, toolbar: ax.toolbar, app: ax.app, description: ax.title })
  // What a line leaves behind for the next (Safe mode's look ahead): held keys, where the pointer is,
  // the address bar, what was typed.
  function after(c, st, ctx) {
    if (c.do === 'hold') st.held = [...st.held, normalizeKeyCombo(c.what)]
    else if (c.do === 'release') st.held = []
    else if (c.do === 'key') { st.bar = ADDRESS_KEYS.has(normalizeKeyCombo(c.keys, st.held)); if (normalizeKeyCombo(c.keys) === 'backspace') typedBack(st.t, Math.min(20, c.repeat || 1)); if (ctx?.pressText) typedAdd(st.t, ctx.pressText) }
    else if (c.do === 'type') typedAdd(st.t, c.text)
    else if (c.do === 'click') { st.bar = barAt(ctx?.ax) || (!!c._field && isAddressBar(c._field)); st.field = c._field || undefined }
    else if (['open', 'url', 'drag'].includes(c.do)) st.bar = false
    if (c.do === 'move') st.focus = c.by ? (st.focus ? { gx: Math.max(0, Math.min(1000, Math.round(st.focus.gx + c.by.dx))), gy: Math.max(0, Math.min(1000, Math.round(st.focus.gy + c.by.dy))) } : null) : { gx: Math.round(c.gx), gy: Math.round(c.gy) }
    else if (['click', 'scroll'].includes(c.do) && !c.here) st.focus = { gx: c.gx, gy: c.gy }
    else if (c.do === 'drag') st.focus = { gx: c.to.gx, gy: c.to.gy }
    else if (['display', 'open'].includes(c.do)) st.focus = null
    if (['open', 'url', 'key', 'display'].includes(c.do)) st.field = undefined
  }

  // The field as it is after typing (a line, or a key that types): something like a key or card number
  // in it, and nothing more happens in this batch, Enter included.
  async function fieldNow() {
    const f = await focusNow()
    if (f && !f.secure && typeof f.value === 'string') {
      const bad = classifyAction({ do: 'type', text: '' }, { field: { value: f.value, sel: [f.value.length, 0] } })
      if (bad.risk === 'blocked') throw fail('The field now holds something like a key, password or card number. Nothing more is done here: ask the person.')
    }
  }
  // One line, run. Its note for the result, or throws why (fail).
  async function run(c, ctx = {}) {
    switch (c.do) {
      case 'click': {
        await sure()
        const g = c.here ? ex.focus : { gx: c.gx, gy: c.gy }
        if (!g) throw fail('Where? The pointer\'s place isn\'t known yet: click X,Y.')
        const p = toPx(g.gx, g.gy)
        await send([clickStep(p, BUTTONS[c.button] ?? 0, Math.min(3, Math.max(1, c.clicks || 1)))], p)
        ex.focus = g
        return null
      }
      case 'move': {
        await sure()
        let g = c.by ? (ex.focus ? { gx: Math.max(0, Math.min(1000, ex.focus.gx + c.by.dx)), gy: Math.max(0, Math.min(1000, ex.focus.gy + c.by.dy)) } : null) : { gx: c.gx, gy: c.gy }
        if (!g) throw fail('The pointer\'s place isn\'t known yet: move X,Y first.')
        g = { gx: Math.round(g.gx), gy: Math.round(g.gy) }
        const to = toPx(g.gx, g.gy)
        // (A few steps on the way, slower for deliberate, as a person's hand would.)
        const from = ex.focus ? toPx(ex.focus.gx, ex.focus.gy) : null
        const n = !from || c.speed === 'fast' ? 1 : c.speed === 'deliberate' ? 12 : 6
        const steps = []
        for (let i = 1; i <= n; i++) steps.push({ t: 'move', x: from ? Math.round(from.x + ((to.x - from.x) * i) / n) : to.x, y: from ? Math.round(from.y + ((to.y - from.y) * i) / n) : to.y, gap: c.speed === 'deliberate' ? 30 : 16 })
        await send(steps)
        ex.focus = g
        return null
      }
      case 'drag': {
        await sure()
        const a = toPx(c.from.gx, c.from.gy)
        const z = toPx(c.to.gx, c.to.gy)
        await send([dragStep(a, z, BUTTONS[c.button] ?? 0)], a)
        ex.focus = { gx: c.to.gx, gy: c.to.gy }
        return null
      }
      case 'scroll': {
        await sure()
        const g = c.here ? ex.focus : { gx: c.gx, gy: c.gy }
        if (!g) throw fail('Where? The pointer\'s place isn\'t known yet: scroll X,Y down.')
        const p = toPx(g.gx, g.gy)
        const steps = [{ t: 'move', ...p, gap: 30 }]
        if (c.here) {
          // (By grid units: a notch is about 40 of them.)
          const notch = (v) => Math.max(-20, Math.min(20, Math.round(v / 40)))
          const ny = notch(c.dy)
          const nx = notch(c.dx)
          for (let i = 0; i < Math.abs(ny); i++) steps.push({ t: 'wheel', ...p, dx: 0, dy: Math.sign(ny) * 120, gap: 20 })
          for (let i = 0; i < Math.abs(nx); i++) steps.push({ t: 'wheel', ...p, dx: Math.sign(nx) * 120, dy: 0, gap: 20 })
        } else {
          const d = c.direction
          const one = { dx: d === 'left' ? -120 : d === 'right' ? 120 : 0, dy: d === 'up' ? -120 : d === 'down' ? 120 : 0 }
          for (let i = 0; i < Math.min(20, c.amount || 3); i++) steps.push({ t: 'wheel', ...p, ...one, gap: 20 })
        }
        await send(steps)
        ex.focus = g
        return null
      }
      case 'type': {
        await send(textSteps(c.text))
        typedAdd(ex.typed, c.text)
        ex.typed.fieldTyped = `${ex.typed.fieldTyped || ''}${c.text}`.slice(-400)
        await fieldNow()
        return `${c.text.length} character${c.text.length === 1 ? '' : 's'}`
      }
      case 'key': {
        const codes = keyCodesOf(c.keys)
        const steps = []
        for (let i = 0; i < Math.min(20, c.repeat || 1); i++) steps.push(...press(codes), { t: 'wait', ms: 30 })
        await send(steps)
        // (Backspace takes the last of what was typed off the stream the secret check reads; a key
        // that types a character goes on it, as a line typed does, and the field is checked after.)
        if (normalizeKeyCombo(c.keys) === 'backspace') { const n = Math.min(20, c.repeat || 1); typedBack(ex.typed, n); ex.typed.fieldTyped = (ex.typed.fieldTyped || '').slice(0, -n) }
        if (ctx.pressText) {
          typedAdd(ex.typed, ctx.pressText)
          ex.typed.fieldTyped = `${ex.typed.fieldTyped || ''}${ctx.pressText}`.slice(-400)
          await fieldNow()
        }
        return null
      }
      case 'hold': {
        // (A modifier only: parseLine refuses a mouse button, and any other key.)
        const codes = keyCodesOf(c.what)
        if (codes.length !== 1 || !Object.values(MODS).includes(codes[0])) throw fail('Only a modifier is held: cmd, ctrl, alt or shift.')
        await send([{ t: 'key', code: codes[0], down: true, gap: 10 }])
        ex.held.push({ code: codes[0], name: normalizeKeyCombo(c.what) })
        return `held: ${heldNames().join(', ')}`
      }
      case 'release':
        await letGo()
        return null
      case 'wait':
        await sleep(Math.min(10000, c.ms))
        if (remote.agentState && !remote.agentState(sid).live) throw Object.assign(fail('The screen was taken back while waiting.'), { ended: true })
        return null
      case 'open': {
        // (On a Mac, through Launch Services: an app by its name, never a file, a Shortcut or another
        // of Spotlight's hits.)
        if (remote.agentOpenApp && os === 'mac') {
          const r = await remote.agentOpenApp(sid, c.app)
          if (r?.paused != null) throw Object.assign(fail(`Paused: someone at the computer is using the mouse or keyboard, so ${c.app} wasn't opened.`), { paused: r.paused })
          if (r?.opened) { ex.focus = null; ex.stale = true; return `opened ${c.app}` }
        }
        if (os === 'linux') throw fail('open isn\'t available on this computer: click the app instead.')
        // (Spotlight on a Mac, Start on Windows: what a person types, so nothing else is run.)
        const steps = os === 'mac' ? [...press(['MetaLeft', 'Space']), { t: 'wait', ms: 350 }] : [...press(['MetaLeft']), { t: 'wait', ms: 500 }]
        await send([...steps, ...textSteps(c.app), { t: 'wait', ms: 600 }, ...press(['Enter'])])
        ex.focus = null
        return `${os === 'mac' ? 'Spotlight' : 'Start'}: ${c.app}`
      }
      case 'url':
        await send([...press(keyCodesOf(`${cmdKey}+l`)), { t: 'wait', ms: 150 }, ...press(keyCodesOf(`${cmdKey}+a`)), ...textSteps(c.address), { t: 'wait', ms: 60 }, ...press(['Enter'])])
        // (What it typed goes on the stream the secret checks read, and counts toward the budget.)
        typedAdd(ex.typed, c.address)
        return null
      case 'display': {
        const list = ex.last?.screens || []
        const d = String(c.display)
        const n = /^\d+$/.test(d) ? Number(d) : list.findIndex((x) => x.toLowerCase().includes(d.toLowerCase())) + 1
        if (list.length && !(n >= 1 && n <= list.length)) throw fail(`There's no display ${plainName(d, 20)}: there ${list.length === 1 ? 'is 1' : `are ${list.length}`}.`)
        ex.screen = String(n || d)
        ex.stale = true
        ex.focus = null
        ex.els = null
        return `the next screenshot shows display ${n || d}`
      }
      case 'confirm': {
        if (!remote.agentCountdown) return 'nobody to ask here; going on'
        // (Placed on the screen as the latest screenshot has it.)
        await sure()
        const go = await remote.agentCountdown(sid, { ms: c.ms, text: c.next || 'The next step', words: c.text, gx: c.gx, gy: c.gy })
        if (!go) throw fail(`The person cancelled: ${c.text}. Don't do it; ask them what they want instead.`)
        return 'the person didn\'t cancel'
      }
      case 'draw':
      case 'annotate':
        await sure()
        remote.agentCompanion?.(sid, { ink: { add: { shape: c.shape || 'label', pts: c.pts || [[c.gx, c.gy]], r: c.r || null, color: c.color || 'red', id: c.id || null, text: c.text || c.label || null } } })
        return null
      case 'clear':
        remote.agentCompanion?.(sid, { ink: { clear: c.id || null } })
        return null
      case 'say':
        remote.agentCompanion?.(sid, { caption: c.text })
        return null
      case 'look':
        ex.wantLook = true
        return 'a screenshot comes with the next turn'
      default:
        throw fail(`"${c.do}" isn't something this computer does.`)
    }
  }
  const touches = (c) => !['say', 'done', 'wait', 'draw', 'annotate', 'clear', 'confirm', 'display', 'look'].includes(c.do)
  // A line that points by the grid (not a control by number, nor where the pointer already is).
  const byGrid = (c) => c.el == null && ((['click', 'move', 'scroll'].includes(c.do) && !c.here && !c.by && c.gx != null) || (c.do === 'drag' && (c.from?.el == null || c.to?.el == null)))
  // What Guide mode can do itself (it presses nothing): the rest it shows the person.
  const NO_PRESS = new Set(['say', 'draw', 'annotate', 'clear', 'wait', 'look', 'done', 'display', 'confirm'])

  // The lines of one batch. { results: [{ line, ok, note, status, cmd? }], finished, said, touched,
  // paused, ended, report }.
  const RANK = { low: 0, medium: 1, high: 2, blocked: 3 }
  async function runLines(lines, { unseen = lookFirst && ex.unseen } = {}) {
    await appsReady()
    const batch = { results: [], finished: null, said: [], touched: false, paused: null, ended: false }
    let skipping = false
    const skipRest = async () => { skipping = true; await letGo() }
    // Every line first (8 at most), so Safe mode can show the whole batch, and confirm the step after it.
    const items = []
    let n = 0
    for (const raw of lines) {
      const line = String(raw ?? '').trim()
      const parsed = parseLine(line, { width: ex.last?.w || 1280, height: ex.last?.h || 800 })
      if (!parsed) continue
      const over = n >= 8
      if (!over) n++
      items.push(...itemsOf(line, parsed, over))
    }
    // A key held goes in one batch: one that would end with a key still down is refused whole as it's
    // read, nothing pressed (and nothing held carries over to the next).
    const open = heldAtEnd(items.filter((x) => !x.over && !x.parsed.error).map((x) => x.parsed.cmd))
    if (open.length) {
      for (const { line, parsed } of items) { const st = { line, cmd: parsed.cmd || null, description: parsed.cmd ? describeCommand(parsed.cmd) : line, ok: false, status: 'failed', note: `refused: this batch would end with ${open.join(' and ')} held. ${HOLD_OVER}` }; batch.results.push(st); onLine(st) }
      batch.refused = true
      batch.report = report(batch)
      return batch
    }
    // (However it ends, a step that throws included: no key left held.)
    try {
      return await runItems(items, batch, skipRest, () => skipping, { unseen })
    } finally {
      if (ex.held.length) await letGo()
    }
  }
  // (type #N TEXT: a click on that control, which must take typing, then the typing.)
  function itemsOf(line, parsed, over) {
    if (parsed.cmd?.do === 'type' && parsed.cmd.el != null) {
      return [{ line: `click #${parsed.cmd.el} (to type into it)`, parsed: { cmd: { do: 'click', el: parsed.cmd.el, button: 'left', clicks: 1, forType: true, raw: line } }, over }, { line: `type ${parsed.cmd.text}`, parsed: { cmd: { do: 'type', text: parsed.cmd.text, raw: line } }, over, part: true }]
    }
    return [{ line, parsed, over }]
  }
  // Drive mode's lines as the model writes them: each run as it comes, judged as it comes, the first
  // that fails skipping the rest, as runLines does. Up to a hold or a confirm: from there the rest of
  // the batch is read whole first, as runLines reads it (refused whole if it would end with a key held;
  // confirm names the step after it). push(line), end(), done: the batch, as runLines gives it.
  function runStream() {
    const queue = []
    let closed = false
    let wake = null
    const batch = { results: [], finished: null, said: [], touched: false, paused: null, ended: false, streamed: true }
    let skipping = false
    const skipRest = async () => { skipping = true; await letGo() }
    const unseen = lookFirst && ex.unseen
    const next = () => new Promise((resolve) => { if (queue.length || closed) resolve(); else wake = resolve })
    const done = (async () => {
      await appsReady()
      let n = 0
      let rest = null
      try {
        for (;;) {
          await next()
          wake = null
          if (!queue.length) { if (closed) break; continue }
          const line = String(queue.shift() ?? '').trim()
          const parsed = parseLine(line, { width: ex.last?.w || 1280, height: ex.last?.h || 800 })
          if (!parsed) continue
          if (rest) { rest.push(line); continue }
          if (batch.finished != null || batch.ended) continue
          if (['hold', 'confirm'].includes(parsed.cmd?.do)) { rest = [line]; continue }
          const over = n >= 8
          if (!over) n++
          await runItems(itemsOf(line, parsed, over), batch, skipRest, () => skipping, { unseen, last: false })
        }
        if (rest && batch.finished == null && !batch.ended) {
          if (skipping) for (const line of rest) batch.results.push({ line, ok: false, note: 'skipped', status: 'skipped' })
          else {
            const sub = await runLines(rest.slice(0, Math.max(0, 8 - n)), { unseen })
            for (const k of ['touched', 'usedGrid', 'changed', 'ended', 'refused', 'letGo']) if (sub[k]) batch[k] = true
            if (sub.paused != null) batch.paused = sub.paused
            if (sub.finished != null) batch.finished = sub.finished
            batch.said.push(...sub.said)
            batch.results.push(...sub.results)
            for (const line of rest.slice(Math.max(0, 8 - n))) batch.results.push({ line, ok: false, note: 'skipped: 8 lines a batch at most', status: 'skipped' })
          }
        }
      } finally {
        if (ex.held.length) await letGo()
      }
      if (skipping && batch.results.some((r) => r.status === 'skipped' || !r.ok)) batch.letGo = true
      if (batch.touched) ex.unseen = true
      batch.report = report(batch)
      return batch
    })()
    return { push: (line) => { queue.push(line); wake?.() }, end: () => { closed = true; wake?.() }, done }
  }
  async function runItems(items, batch, skipRest, skippingNow, { unseen = lookFirst && ex.unseen, last = true } = {}) {
    layout = null
    let typedOnCard = false
    if (!ex.els && items.some((it) => !it.over && (it.parsed.cmd?.el != null || it.parsed.cmd?.from?.el != null || it.parsed.cmd?.to?.el != null))) await elements()
    // Safe mode: one Approve or Skip for a batch that can change anything, each line in words (named
    // by its control where the helper can read it) with its risk.
    let approved = null
    if (ex.mode === 'safe') {
      const sim = { held: heldNames(), focus: ex.focus, t: { text: ex.typed.text || '', pieces: [...(ex.typed.pieces || [])], approvedAt: ex.typed.approvedAt || 0 }, bar: !!ex.typed.bar, warned: new Set(ex.warned) }
      const plan = []
      for (const it of items) {
        if (it.over || it.parsed.error) continue
        // (Nothing is free while a key is held: a word typed with a key down is a shortcut.)
        const holding = sim.held.length > 0
        const rc = await resolve(it.parsed.cmd, { soft: true }).catch(() => it.parsed.cmd)
        const ctx = await ctxOf(rc, sim)
        const c = named(rc, ctx.title, ctx.dropTitle)
        const cls = judge(c, ctx)
        plan.push({ it, c, cls, holding, typing: c.do === 'type' || !!ctx.pressText })
        after(c, sim, ctx)
        if (touches(c) && !FREE.has(c.do)) sim.touched = true
        if (ctx.app && appLimit(ctx.app, ctx.limits) && !FREE.has(c.do) && cls.risk !== 'blocked') sim.warned.add(ctx.app)
      }
      if (plan.some((p) => (!FREE.has(p.c.do) || p.holding) && p.cls.risk !== 'blocked')) {
        // (Each line as written and in our words, the whole text to be typed: nothing cut short.)
        const steps = plan.map((p) => ({ line: p.it.line, cmd: p.c, description: describeCommand(p.c), ...(p.c.do === 'type' ? { full: p.c.text } : {}), ...(p.holding ? { holding: true } : {}), risk: p.cls.risk, riskReason: p.cls.reason, status: 'confirm', ok: true, note: null }))
        for (const st of steps) onLine(st)
        const go = await approve({ batch: steps, description: steps.map((x) => x.description).join(', '), risk: steps.some((x) => x.risk === 'high') ? 'high' : 'medium' })
        if (!go) {
          for (const st of steps) { Object.assign(st, { ok: false, status: 'rejected', note: 'The person skipped this batch.' }); batch.results.push(st); onLine(st) }
          batch.skipped = true
          batch.report = report(batch)
          return batch
        }
        approved = new Map(plan.map((p, i) => [p.it, { risk: p.cls.risk, step: steps[i] }]))
        typedOnCard = plan.some((p) => p.typing)
      }
    }
    for (const [i, it] of items.entries()) {
      const { line, parsed } = it
      if (it.over) { batch.results.push({ line, ok: false, note: 'skipped: 8 lines a batch at most', status: 'skipped' }); continue }
      const was = approved?.get(it)?.step
      if (skippingNow()) { const st = was || { line, cmd: parsed.cmd || null, description: parsed.cmd ? describeCommand(parsed.cmd) : line }; Object.assign(st, { ok: false, note: 'skipped', status: 'skipped' }); batch.results.push(st); onLine(st); continue }
      if (parsed.error) { batch.results.push({ line, ok: false, note: parsed.error, status: 'failed' }); await skipRest(); continue }
      // (A point by the grid needs a screenshot taken since the screen last changed.)
      if (unseen && byGrid(parsed.cmd) && ex.mode !== 'guide') {
        const st = was || { line, cmd: parsed.cmd, description: describeCommand(parsed.cmd) }
        Object.assign(st, { ok: false, status: 'failed', note: 'not done: the screen may have changed since your last screenshot. Use a control\'s number, or write look and point once you\'ve seen it.' })
        batch.results.push(st); onLine(st); ex.wantLook = true; await skipRest(); continue
      }
      // (A control by its number: found again now, and not pressed if it changed or went.)
      let rc
      try { rc = await resolve(parsed.cmd) } catch (e) {
        const st = was || { line, cmd: parsed.cmd, description: describeCommand(parsed.cmd) }
        Object.assign(st, { ok: false, status: 'failed', note: e.line ? e.message : 'not done: that control couldn\'t be found again.' })
        if (e.changed) batch.changed = true
        batch.results.push(st); onLine(st); await skipRest(); continue
      }
      if (rc.forType && !TEXT_ROLES.has(rc.role || '')) {
        const st = was || { line, cmd: rc, description: describeCommand(rc) }
        Object.assign(st, { ok: false, status: 'failed', note: `#${rc.el} is a ${roleWord(rc.role)}, not something that takes typing: click it, or type into a text field.` })
        batch.results.push(st); onLine(st); await skipRest(); continue
      }
      const ctx = await ctxOf(rc)
      const c = named(rc, ctx.title, ctx.dropTitle)
      const cls = judge(c, ctx)
      // (Safe mode: the batch was approved, so it runs; blocked lines never.)
      const gate = ex.mode === 'safe' ? (cls.risk === 'blocked' ? 'block' : 'execute') : shouldGateAction(ex.mode, cls)
      const step = was || { line, cmd: c, ok: true, note: null }
      Object.assign(step, { cmd: c, description: describeCommand(c), risk: cls.risk, riskReason: cls.reason, status: 'acting' })
      onLine(step)
      if (c.do === 'done') { step.status = 'done'; batch.finished = c.summary; batch.results.push(step); onLine(step); break }
      if (c.do === 'say') batch.said.push(c.text)
      if (gate === 'block') {
        Object.assign(step, { ok: false, status: 'blocked', note: `blocked: ${cls.reason}`, ...(cls.limit ? { limit: cls.limit } : {}) })
        // (Said on the screen too, in our words, until the next step runs.)
        remote.agentCompanion?.(sid, { note: `Not done: ${cls.reason}` })
        ex.noted = true
        batch.results.push(step); onLine(step); await skipRest(); continue
      }
      // (Approved, then the screen changed under it: riskier now than what the person saw. Asked again.)
      if (approved && cls.risk === 'high' && RANK[approved.get(it)?.risk ?? 'low'] < RANK.high) {
        Object.assign(step, { ok: false, status: 'rejected', note: `The screen changed since this batch was approved: this would now ${step.description}. Not done; it's asked again.` })
        batch.results.push(step)
        onLine(step)
        await skipRest()
        continue
      }
      if (c.do === 'confirm') {
        // (The step it's for, in our words where we can tell; the model's own words quoted beside them.)
        const next = items[i + 1]?.parsed?.cmd
        const nextCtx = next ? await ctxOf(next) : null
        c.next = next ? describeCommand(named(next, nextCtx.title, nextCtx.dropTitle)) : null
      }
      // (Guide mode: one step at a time shown to the person, where and what, and they do it: nothing
      // is pressed. Words, drawings and looks go on as they are.)
      if (gate === 'guide' && !NO_PRESS.has(c.do)) {
        if (batch.guided) { Object.assign(step, { ok: false, status: 'skipped', note: 'skipped: Guide mode shows one step at a time' }); batch.results.push(step); onLine(step); continue }
        const p = c.do === 'drag' ? c.from : c.gx != null ? { gx: c.gx, gy: c.gy } : c.here && ex.focus ? ex.focus : null
        const words = describeCommand(c)
        remote.agentCompanion?.(sid, { ink: { clear: 'guide' } })
        if (p) remote.agentCompanion?.(sid, { ink: { add: { shape: 'circle', pts: [[p.gx, p.gy]], r: 22, color: 'blue', id: 'guide', text: null } } })
        remote.agentCompanion?.(sid, { ink: { add: { shape: 'label', pts: [[p?.gx ?? 500, Math.max(0, (p?.gy ?? 500) - 45)]], r: null, color: 'blue', id: 'guide', text: words } }, caption: words })
        Object.assign(step, { status: 'guided', note: 'shown to the person, who does it' })
        batch.guided = { description: words, gx: p?.gx ?? null, gy: p?.gy ?? null }
        batch.results.push(step)
        onLine(step)
        continue
      }
      if (gate === 'guide') {
        if (c.do === 'done') { step.status = 'done'; batch.finished = c.summary; batch.results.push(step); onLine(step); break }
        if (c.do === 'confirm') { Object.assign(step, { status: 'executed', note: 'Guide mode: the person decides each step' }); batch.results.push(step); onLine(step); continue }
      }
      if (gate === 'preview') {
        // (Dry-run: drawings and words still show; nothing is pressed.)
        if (['draw', 'annotate', 'clear', 'say'].includes(c.do)) await run(c).catch(() => {})
        Object.assign(step, { status: 'planned', note: 'planned (Dry-run: nothing pressed)' })
        batch.results.push(step)
        onLine(step)
        continue
      }
      if (gate === 'confirm' || gate === 'countdown') {
        step.status = 'confirm'
        onLine(step)
        // (Never a risky step while the person is still speaking: it waits until they've finished.)
        for (const until = mono() + 120000; speaking() && mono() < until;) await sleep(150)
        const p = pointOf(c)
        const go = gate === 'confirm' ? await approve(step) : remote.agentCountdown ? await remote.agentCountdown(sid, { ms: 3000, text: step.description, gx: p?.gx ?? 500, gy: p?.gy ?? 500 }) : true
        if (!go) { Object.assign(step, { ok: false, status: 'rejected', note: gate === 'confirm' ? 'The person skipped this step.' : 'The person cancelled this step, or didn\'t approve it in time.' }); batch.results.push(step); onLine(step); await skipRest(); continue }
        // (What it's about, looked at again now that it may go: not what the person was shown, not pressed.)
        const moved = await movedSince(parsed.cmd, c, ctx)
        if (moved) { Object.assign(step, { ok: false, status: 'rejected', note: moved }); batch.changed = true; batch.results.push(step); onLine(step); await skipRest(); continue }
        // (The person approved this step itself, and it types: the budget starts again after it.)
        if ((gate === 'confirm' || go === 'approved') && (c.do === 'type' || ctx.pressText)) step.byPerson = true
        step.status = 'acting'
      }
      const t0 = Date.now()
      try {
        step.note = await run(c, ctx)
        // (Approved by the person, not a countdown run out: what it typed is theirs, and the letters
        // and digits budget starts again after it.)
        if (step.byPerson) { delete step.byPerson; ex.typed.approvedAt = mono() }
        if (c.do === 'key') ex.typed.bar = ADDRESS_KEYS.has(normalizeKeyCombo(c.keys, heldNames()))
        else if (c.do === 'click') ex.typed.bar = barAt(ctx.ax)
        else if (['open', 'url', 'drag'].includes(c.do)) ex.typed.bar = false
        step.status = 'executed'
        step.ms = Date.now() - t0
        if (ex.noted && touches(c)) { ex.noted = false; remote.agentCompanion?.(sid, { note: null }) }
        if (ctx.app && appLimit(ctx.app, ctx.limits) && !FREE.has(c.do)) ex.warned.add(ctx.app)
        if (touches(c)) { batch.touched = true; ex.touchedAt = mono() }
        if (byGrid(parsed.cmd)) batch.usedGrid = true
        ex.ran.push(line)
        if (ex.ran.length > RAN_KEPT) ex.ran.splice(0, ex.ran.length - RAN_KEPT)
      } catch (e) {
        Object.assign(step, { ok: false, status: e.paused != null ? 'paused' : 'failed', note: e.line ? e.message : `${String(e.message || e).slice(0, 200)}${['locked', 'key', 'outside', 'noShot', 'screen', 'noWatch'].includes(e.code) ? '' : ' Nothing more was pressed.'}` })
        if (e.paused != null) batch.paused = e.paused
        if (e.ended || e.code === 'ended') batch.ended = true
        await skipRest()
      }
      batch.results.push(step)
      onLine(step)
      if (batch.ended) break
    }
    if (!last) return batch
    if (skippingNow() && batch.results.some((r) => r.status === 'skipped' || !r.ok)) batch.letGo = true
    // (Safe mode's card showed each piece it typed, and the person approved them: the budget starts
    // again after them. Not before they ran, so each is judged as it was on the card; and only a card
    // that typed: an Approve of a click says nothing of what was typed before.)
    if (approved && typedOnCard) ex.typed.approvedAt = mono()
    // (Ended by done, or by the screen taken back, with a key held: let go of, never kept.)
    if (ex.held.length) await letGo()
    if (batch.touched) ex.unseen = true
    batch.report = report(batch)
    return batch
  }
  function report(batch) {
    const lines = batch.results.map((r) => `${r.ok ? '✓' : '✗'} ${r.line}${r.note ? ` → ${r.note}` : ''}`)
    if (batch.letGo) lines.push('(After a failure the rest was skipped, and anything held was let go of.)')
    return lines.join('\n') || '(No commands: one command a line.)'
  }

  // The screen after a batch: settled where it touched, then the front window's controls (where the
  // helper can list them) and the screenshot, with the context header. image: false for no screenshot
  // (the model works from the list), and one the same as the last shown isn't sent again (unchanged).
  // max: the screenshot's size at most. The agent's computer tool always gets one.
  async function look({ touched = true, image = true, max = null, list = true, pause = true } = {}) {
    await appsReady()
    if (pause) await sleep(touched ? 120 : 40)
    if (touched && remote.agentLook && ex.last) {
      const region = ex.focus ? regionAround(ex.focus.gx, ex.focus.gy, 350) : { x: 0, y: 0, w: 1, h: 1 }
      const t0 = Date.now()
      let prev = await remote.agentLook(sid, { screen: ex.screen, region, side: LOOK_SIDE }).catch(() => null)
      while (prev && Date.now() - t0 < SETTLE_MS - 120) {
        await sleep(LOOK_EVERY_MS)
        const next = await remote.agentLook(sid, { screen: ex.screen, region, side: LOOK_SIDE }).catch(() => null)
        const change = lookChange(prev?.look, next?.look)
        prev = next
        if (change == null || change < QUIET) break
      }
      ex.settledMs = Date.now() - t0
    }
    ex.wantLook = false
    // (While an app is set to Never, nothing of it goes to the model: before a picture, what's on the
    // screen it would be of.)
    const guarded = anyNever()
    const hidden = guarded && image ? await neverOnScreen(remote, sid, { screen: ex.screen, limits: limits(), known: ex.els }) : null
    if (hidden?.front || hidden?.unknown) return neverLook(hidden)
    let shot = null
    let unchanged = false
    if (image && !hidden) {
      const r = await still({ max })
      const hash = crypto.createHash('sha1').update(String(r.data || '')).digest('base64')
      if (r.data && hash === ex.sentHash) unchanged = true
      else { shot = { type: r.type, data: r.data }; ex.sentHash = hash }
      ex.unseen = false
    }
    // (Then the controls, in that still's pixels: their middles on the grid.)
    if (list) await elements()
    // (And the controls just listed: of an app set to Never, or of one that can't be told, neither they
    // nor the picture go.)
    if (guarded && list && ex.els) {
      const app = ex.els.app
      const stop = !app ? { unknown: true } : appLimit(app, limits()) === 'never' ? { front: true, app, name: plainName(ex.els.appName || '', 40) || null } : null
      if (stop) { if (shot) ex.sentHash = null; return neverLook(stop) }
    }
    return { image: shot, w: ex.last?.w || 1280, h: ex.last?.h || 800, screens: ex.last?.screens || [], header: header(), elements: ex.els ? elementsText(ex.els) : null, thin: !ex.els || ex.els.thin, unchanged, ...(hidden ? { withheld: hidden.name || 'An app set to Never' } : {}) }
  }
  // The look an app set to Never stops: no picture, no controls; never: why (its name, or unknown).
  const neverLook = (nv) => ({ image: null, w: ex.last?.w || 1280, h: ex.last?.h || 800, screens: ex.last?.screens || [], header: header(), elements: null, thin: true, unchanged: false, never: nv.unknown ? { unknown: true, name: null } : { app: nv.app, name: nv.name || 'The app in front' } })
  function header() {
    return contextHeader({ now: new Date(), held: heldNames(), ran: ex.ran, displays: ex.last?.screens?.length || 1, shown: ex.last?.n || 1, pointer: ex.focus })
  }

  return { runLines, runStream, look, header, still, letGo, state: ex }
}
