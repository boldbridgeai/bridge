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
// Drawings, say and confirm's countdown go to the companion on this computer (remote.js
// agentCompanion: the desktop app draws them over the screen, left out of every capture) and to the
// person's Screen Pilot and phone.
import { parseLine, classifyAction, shouldGateAction, describeCommand, contextHeader, regionAround, lookChange, normalizeKeyCombo, isAddressBar, heldAtEnd, typedAdd, typedBack, budgetOf, pressedText, mono, FREE, ADDRESS_KEYS, HOLD_OVER } from '../shared/screenpilot.js'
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
export function makeExecutor({ remote, sid, thisName = () => 'This computer', os = 'mac', mode = 'drive', approve = async () => false, onLine = () => {}, screen = null, typed = { text: '', pieces: [] } }) {
  const ex = {
    typed,
    mode,
    held: [], // { code, name }: the modifiers down now, in the order they went down
    focus: null, // { gx, gy }: where the pointer is, on the grid
    ran: [], // the lines that ran, newest last
    screen, // the display it looks at (a name or number, as remote.js takes it)
    last: null, // the latest screenshot: { w, h, screens, n }
    stale: true, // a display was picked since: a screenshot before pointing
  }
  void thisName
  const cmdKey = os === 'mac' ? 'cmd' : 'ctrl'

  async function still() {
    const r = await remote.agentStill(sid, { screen: ex.screen, region: null })
    ex.last = { w: r.w, h: r.h, screens: r.screens || [], n: r.screen?.n || 1 }
    ex.stale = false
    return r
  }
  const toPx = (gx, gy) => ({ x: Math.round((gx / 1000) * (ex.last.w - 1)), y: Math.round((gy / 1000) * (ex.last.h - 1)) })
  async function sure() { if (!ex.last || ex.stale) await still() }

  // Steps into the screen, through remote.js: paused (someone here) or ended stops the batch.
  async function send(steps, at = null) {
    if (!steps.length) return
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
  // The control there (Accessibility, by the latest screenshot's pixels): { title, ax } (ax: what the
  // helper said), { unnamed } when it couldn't say in time, or null.
  async function titleAt(c, sim = null, g = pointOf(c, sim)) {
    if (!g || !remote.agentAxAt) return null
    await sure()
    const r = await remote.agentAxAt(sid, toPx(g.gx, g.gy)).catch(() => null)
    if (r?.timeout) return { unnamed: true }
    return r ? { title: r.title ? String(r.title).trim().slice(0, 80) : null, ax: r } : null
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
    const at = await titleAt(c, sim)
    const drop = c.do === 'drag' ? await titleAt(c, sim, c.to) : null
    const t = sim ? sim.t : ex.typed
    const held = sim ? sim.held : heldNames()
    const keys = c.do === 'key' ? normalizeKeyCombo(c.keys, held) : ''
    const pressText = c.do === 'key' ? pressedText(c, held, await layoutNow()) : ''
    const typing = c.do === 'type' || !!pressText
    const field = typing || keys === 'cmd+h' ? await focusNow() : null
    // (An address bar: the field says so, or the keys, or a click, put the focus there.)
    const bar = (field ? isAddressBar(field) : false) || (sim ? sim.bar : !!ex.typed.bar)
    // (A drag: each end named by its control, else by its app, "Finder" or the window's.)
    const title = at?.title || (c.do === 'drag' ? at?.ax?.appName : null) || null
    const dropTitle = drop?.title || drop?.ax?.appName || null
    return { held, typed: t.text || '', budget: budgetOf(t), pressText, addressBar: bar, field: typing ? field : null, fieldTyped: field ? ex.typed.fieldTyped || '' : t.text || '', front: field?.front || null, title, unnamed: !!at?.unnamed, ax: at?.ax || null, dropTitle, dropUnnamed: !!drop?.unnamed, fromApp: at?.ax?.app || null, dropApp: drop?.ax?.app || null }
  }
  // A line with its control's own title beside the model's words (both judged; ours shown, its quoted),
  // and a drag's drop target.
  const named = (c, title, dropTitle = null) => (title || dropTitle ? { ...c, ...(title ? { title } : {}), ...(dropTitle ? { dropTitle } : {}) } : c)
  // A click there puts the focus in a browser's address bar: a text field in its toolbar.
  const barAt = (ax) => !!ax && isAddressBar({ role: ax.role, identifier: ax.identifier, toolbar: ax.toolbar, app: ax.app, description: ax.title })
  // What a line leaves behind for the next (Safe mode's look ahead): held keys, where the pointer is,
  // the address bar, what was typed.
  function after(c, st, ctx) {
    if (c.do === 'hold') st.held = [...st.held, normalizeKeyCombo(c.what)]
    else if (c.do === 'release') st.held = []
    else if (c.do === 'key') { st.bar = ADDRESS_KEYS.has(normalizeKeyCombo(c.keys, st.held)); if (normalizeKeyCombo(c.keys) === 'backspace') typedBack(st.t, Math.min(20, c.repeat || 1)); if (ctx?.pressText) typedAdd(st.t, ctx.pressText) }
    else if (c.do === 'type') typedAdd(st.t, c.text)
    else if (c.do === 'click') st.bar = barAt(ctx?.ax)
    else if (['open', 'url', 'drag'].includes(c.do)) st.bar = false
    if (c.do === 'move') st.focus = c.by ? (st.focus ? { gx: Math.max(0, Math.min(1000, Math.round(st.focus.gx + c.by.dx))), gy: Math.max(0, Math.min(1000, Math.round(st.focus.gy + c.by.dy))) } : null) : { gx: Math.round(c.gx), gy: Math.round(c.gy) }
    else if (['click', 'scroll'].includes(c.do) && !c.here) st.focus = { gx: c.gx, gy: c.gy }
    else if (c.do === 'drag') st.focus = { gx: c.to.gx, gy: c.to.gy }
    else if (['display', 'open'].includes(c.do)) st.focus = null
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
        if (os === 'linux') throw fail('open isn\'t available on this computer: click the app instead.')
        // (Spotlight on a Mac, Start on Windows: what a person types, so nothing else is run.)
        const steps = os === 'mac' ? [...press(['MetaLeft', 'Space']), { t: 'wait', ms: 350 }] : [...press(['MetaLeft']), { t: 'wait', ms: 500 }]
        await send([...steps, ...textSteps(c.app), { t: 'wait', ms: 600 }, ...press(['Enter'])])
        ex.focus = null
        return `${os === 'mac' ? 'Spotlight' : 'Start'}: ${c.app}`
      }
      case 'url':
        await send([...press(keyCodesOf(`${cmdKey}+l`)), { t: 'wait', ms: 150 }, ...press(keyCodesOf(`${cmdKey}+a`)), ...textSteps(c.address), { t: 'wait', ms: 60 }, ...press(['Enter'])])
        return null
      case 'display': {
        const list = ex.last?.screens || []
        const d = String(c.display)
        const n = /^\d+$/.test(d) ? Number(d) : list.findIndex((x) => x.toLowerCase().includes(d.toLowerCase())) + 1
        if (list.length && !(n >= 1 && n <= list.length)) throw fail(`There's no display ${plainName(d, 20)}: there ${list.length === 1 ? 'is 1' : `are ${list.length}`}.`)
        ex.screen = String(n || d)
        ex.stale = true
        ex.focus = null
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
      default:
        throw fail(`"${c.do}" isn't something this computer does.`)
    }
  }
  const touches = (c) => !['say', 'done', 'wait', 'draw', 'annotate', 'clear', 'confirm', 'display'].includes(c.do)

  // The lines of one batch. { results: [{ line, ok, note, status, cmd? }], finished, said, touched,
  // paused, ended, report }.
  const RANK = { low: 0, medium: 1, high: 2, blocked: 3 }
  async function runLines(lines) {
    const batch = { results: [], finished: null, said: [], touched: false, paused: null, ended: false }
    let skipping = false
    const skipRest = async () => { skipping = true; await letGo() }
    // Every line first (8 at most), so Safe mode can show the whole batch, and confirm the step after it.
    const items = []
    for (const raw of lines) {
      const line = String(raw ?? '').trim()
      const parsed = parseLine(line, { width: ex.last?.w || 1280, height: ex.last?.h || 800 })
      if (!parsed) continue
      items.push({ line, parsed, over: items.filter((x) => !x.over).length >= 8 })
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
      return await runItems(items, batch, skipRest, () => skipping)
    } finally {
      if (ex.held.length) await letGo()
    }
  }
  async function runItems(items, batch, skipRest, skippingNow) {
    layout = null
    let typedOnCard = false
    // Safe mode: one Approve or Skip for a batch that can change anything, each line in words (named
    // by its control where the helper can read it) with its risk.
    let approved = null
    if (ex.mode === 'safe') {
      const sim = { held: heldNames(), focus: ex.focus, t: { text: ex.typed.text || '', pieces: [...(ex.typed.pieces || [])], approvedAt: ex.typed.approvedAt || 0 }, bar: !!ex.typed.bar }
      const plan = []
      for (const it of items) {
        if (it.over || it.parsed.error) continue
        // (Nothing is free while a key is held: a word typed with a key down is a shortcut.)
        const holding = sim.held.length > 0
        const ctx = await ctxOf(it.parsed.cmd, sim)
        const c = named(it.parsed.cmd, ctx.title, ctx.dropTitle)
        const cls = classifyAction(c, ctx)
        plan.push({ it, c, cls, holding, typing: c.do === 'type' || !!ctx.pressText })
        after(c, sim, ctx)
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
      const ctx = await ctxOf(parsed.cmd)
      const c = named(parsed.cmd, ctx.title, ctx.dropTitle)
      const cls = classifyAction(c, ctx)
      // (Safe mode: the batch was approved, so it runs; blocked lines never.)
      const gate = ex.mode === 'safe' ? (cls.risk === 'blocked' ? 'block' : 'execute') : shouldGateAction(ex.mode, cls)
      const step = was || { line, cmd: c, ok: true, note: null }
      Object.assign(step, { cmd: c, description: describeCommand(c), risk: cls.risk, riskReason: cls.reason, status: 'acting' })
      onLine(step)
      if (c.do === 'done') { step.status = 'done'; batch.finished = c.summary; batch.results.push(step); onLine(step); break }
      if (c.do === 'say') batch.said.push(c.text)
      if (gate === 'block') { Object.assign(step, { ok: false, status: 'blocked', note: `blocked: ${cls.reason}` }); batch.results.push(step); onLine(step); await skipRest(); continue }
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
        const p = pointOf(c)
        const go = gate === 'confirm' ? await approve(step) : remote.agentCountdown ? await remote.agentCountdown(sid, { ms: 3000, text: step.description, gx: p?.gx ?? 500, gy: p?.gy ?? 500 }) : true
        if (!go) { Object.assign(step, { ok: false, status: 'rejected', note: gate === 'confirm' ? 'The person skipped this step.' : 'The person cancelled this step, or didn\'t approve it in time.' }); batch.results.push(step); onLine(step); await skipRest(); continue }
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
        if (touches(c)) batch.touched = true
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
    if (skippingNow() && batch.results.some((r) => r.status === 'skipped' || !r.ok)) batch.letGo = true
    // (Safe mode's card showed each piece it typed, and the person approved them: the budget starts
    // again after them. Not before they ran, so each is judged as it was on the card; and only a card
    // that typed: an Approve of a click says nothing of what was typed before.)
    if (approved && typedOnCard) ex.typed.approvedAt = mono()
    // (Ended by done, or by the screen taken back, with a key held: let go of, never kept.)
    if (ex.held.length) await letGo()
    batch.report = report(batch)
    return batch
  }
  function report(batch) {
    const lines = batch.results.map((r) => `${r.ok ? '✓' : '✗'} ${r.line}${r.note ? ` → ${r.note}` : ''}`)
    if (batch.letGo) lines.push('(After a failure the rest was skipped, and anything held was let go of.)')
    return lines.join('\n') || '(No commands: one command a line.)'
  }

  // The screenshot after a batch: settled where it touched, with the context header.
  async function look({ touched = true } = {}) {
    await sleep(touched ? 120 : 40)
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
    const r = await still()
    return { image: { type: r.type, data: r.data }, w: r.w, h: r.h, screens: r.screens || [], header: header() }
  }
  function header() {
    return contextHeader({ now: new Date(), held: heldNames(), ran: ex.ran, displays: ex.last?.screens?.length || 1, shown: ex.last?.n || 1, pointer: ex.focus })
  }

  return { runLines, look, header, still, letGo, state: ex }
}
