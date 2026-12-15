// Screen Pilot's lines, run on this computer's screen (shared/screenpilot.js is the language): one
// executor per session, for Screen Pilot (screenpilot.js) and for an agent given the screen with
// @screen (screenuse.js, its `computer` tool). Everything it sees and presses goes through remote.js's
// agent session (agentStill, agentLook, agentInput), so the guardrails there hold as they do for any
// agent: the screen locked, someone at the computer, Stop, the Bridge AI Screen helper's permissions.
//
//   runLines(lines)   each line in order: ✓ ran, ✗ failed (why) or skipped. The first to fail skips the
//                     rest and lets go of anything held. A mode gates each by its risk (Dry-run plans
//                     only; Safe asks Approve or Skip for a high-risk one; an agent's @screen gives the
//                     person a few seconds' countdown to cancel one); a blocked one never runs.
//   look()            the screenshot after a batch, once the part of the screen it touched has
//                     settled (opendive's way: small grey pictures of that part, ~90 ms apart, until two
//                     barely differ, at most about a second), with the context header: the time, what's
//                     held, what ran, the displays.
// Drawings, say and confirm's countdown go to the companion on this computer (remote.js
// agentCompanion: the desktop app draws them over the screen, left out of every capture) and to the
// person's Screen Pilot and phone.
import { parseLine, classifyAction, shouldGateAction, describeCommand, contextHeader, regionAround, lookChange, normalizeKeyCombo } from '../shared/screenpilot.js'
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

// remote: remote.js's. sid: its agent session. mode: 'dry-run' | 'safe' | 'drive' | 'agent'.
// approve(step): Safe mode's Approve or Skip (true to go on). os: 'mac' | 'windows' | 'linux'.
// onLine(step): each line as it goes (the plan the person sees). screen: the display to start on.
export function makeExecutor({ remote, sid, thisName = () => 'This computer', os = 'mac', mode = 'drive', approve = async () => false, onLine = () => {}, screen = null }) {
  const ex = {
    mode,
    held: [], // { code } | { b }: what's down now, in the order it went down
    focus: null, // { gx, gy }: where the pointer is, on the grid
    ran: [], // the lines that ran, newest last
    screen, // the display it looks at (a name or number, as remote.js takes it)
    last: null, // the latest screenshot: { w, h, screens, n }
    stale: true, // a display was picked since: a screenshot before pointing
  }
  const name = () => thisName()
  const OS = os === 'mac' ? 'macOS' : os === 'windows' ? 'Windows' : 'Linux'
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
    if (r?.paused != null) throw Object.assign(fail(`Paused: someone at ${name()} is using the mouse or keyboard, so nothing ${r.partial ? 'more ' : ''}was pressed.`), { paused: r.paused })
    if (r?.ended) throw Object.assign(fail('The screen was taken back: Stop, or Remote Access changed.'), { ended: true })
  }
  async function letGo() {
    if (!ex.held.length) return
    const steps = []
    const p = ex.focus && ex.last ? toPx(ex.focus.gx, ex.focus.gy) : null
    for (const h of [...ex.held].reverse()) {
      if (h.code) steps.push({ t: 'key', code: h.code, down: false, gap: 10 })
      else if (p) steps.push({ t: 'up', b: h.b, ...p, gap: 10 })
    }
    ex.held = []
    try { await remote.agentInput(sid, steps) } catch { /* remote.js lets go of all of it as a session ends */ }
  }
  const heldNames = () => ex.held.map((h) => h.name)

  // One line, run. Its note for the result, or throws why (fail).
  async function run(c) {
    switch (c.do) {
      case 'click': {
        await sure()
        const g = c.here ? ex.focus : { gx: c.gx, gy: c.gy }
        if (!g) throw fail('Where? The pointer\'s place isn\'t known yet: click X,Y.')
        const p = toPx(g.gx, g.gy)
        const b = BUTTONS[c.button] ?? 0
        const n = Math.min(3, Math.max(1, c.clicks || 1))
        const steps = [{ t: 'move', ...p, gap: 30 }]
        for (let i = 0; i < n; i++) steps.push({ t: 'down', b, ...p, gap: 40 }, { t: 'up', b, ...p, gap: n > 1 ? 70 : 12 })
        await send(steps, p)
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
        const b = BUTTONS[c.button] ?? 0
        const steps = [{ t: 'move', ...a, gap: 30 }, { t: 'down', b, ...a, gap: 80 }]
        for (let i = 1; i <= 10; i++) steps.push({ t: 'move', x: Math.round(a.x + ((z.x - a.x) * i) / 10), y: Math.round(a.y + ((z.y - a.y) * i) / 10), gap: 25 })
        steps.push({ t: 'up', b, ...z, gap: 30 })
        await send(steps, a)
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
      case 'type':
        await send(textSteps(c.text))
        return `${c.text.length} character${c.text.length === 1 ? '' : 's'}`
      case 'key': {
        const codes = keyCodesOf(c.keys)
        const steps = []
        for (let i = 0; i < Math.min(20, c.repeat || 1); i++) steps.push(...press(codes), { t: 'wait', ms: 30 })
        await send(steps)
        return null
      }
      case 'hold': {
        if (['left', 'right', 'middle'].includes(c.what)) {
          if (!ex.focus) throw fail('Move the pointer first: the button goes down where it is.')
          await sure()
          const b = BUTTONS[c.what]
          await send([{ t: 'down', b, ...toPx(ex.focus.gx, ex.focus.gy), gap: 30 }])
          ex.held.push({ b, name: `${c.what} button` })
        } else {
          const codes = keyCodesOf(c.what)
          if (codes.length !== 1) throw fail('Hold one key at a time: hold shift, then hold cmd.')
          await send([{ t: 'key', code: codes[0], down: true, gap: 10 }])
          ex.held.push({ code: codes[0], name: normalizeKeyCombo(c.what) })
        }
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
        if (list.length && !(n >= 1 && n <= list.length)) throw fail(`There's no display ${plainName(d, 20)}: ${list.map((x, i) => `${i + 1}. ${x}`).join(', ')}.`)
        ex.screen = String(n || d)
        ex.stale = true
        ex.focus = null
        return `the next screenshot shows display ${n || d}`
      }
      case 'confirm': {
        if (!remote.agentCountdown) return 'nobody to ask here; going on'
        // (Placed on the screen as the latest screenshot has it.)
        await sure()
        const go = await remote.agentCountdown(sid, { ms: c.ms, text: c.text, gx: c.gx, gy: c.gy })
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
  async function runLines(lines) {
    const batch = { results: [], finished: null, said: [], touched: false, paused: null, ended: false }
    let skipping = false
    const skipRest = async () => { skipping = true; await letGo() }
    let n = 0
    for (const raw of lines) {
      const line = String(raw ?? '').trim()
      const parsed = parseLine(line, { width: ex.last?.w || 1280, height: ex.last?.h || 800 })
      if (!parsed) continue
      if (++n > 8) { batch.results.push({ line, ok: false, note: 'skipped: 8 lines a batch at most', status: 'skipped' }); continue }
      if (skipping) { const st = { line, cmd: parsed.cmd || null, description: parsed.cmd ? describeCommand(parsed.cmd) : line, ok: false, note: 'skipped', status: 'skipped' }; batch.results.push(st); onLine(st); continue }
      if (parsed.error) { batch.results.push({ line, ok: false, note: parsed.error, status: 'failed' }); await skipRest(); continue }
      const c = parsed.cmd
      const cls = classifyAction(c)
      const gate = shouldGateAction(ex.mode, cls)
      const step = { line, cmd: c, description: describeCommand(c), risk: cls.risk, riskReason: cls.reason, status: 'acting', ok: true, note: null }
      onLine(step)
      if (c.do === 'done') { step.status = 'done'; batch.finished = c.summary; batch.results.push(step); onLine(step); break }
      if (c.do === 'say') batch.said.push(c.text)
      if (gate === 'block') { Object.assign(step, { ok: false, status: 'blocked', note: `blocked: ${cls.reason}` }); batch.results.push(step); onLine(step); await skipRest(); continue }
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
        const go = gate === 'confirm' ? await approve(step) : remote.agentCountdown ? await remote.agentCountdown(sid, { ms: 3000, text: step.description, gx: c.gx ?? c.from?.gx ?? 500, gy: c.gy ?? c.from?.gy ?? 500 }) : true
        if (!go) { Object.assign(step, { ok: false, status: 'rejected', note: gate === 'confirm' ? 'The person skipped this step.' : 'The person cancelled this step.' }); batch.results.push(step); onLine(step); await skipRest(); continue }
        step.status = 'acting'
      }
      const t0 = Date.now()
      try {
        step.note = await run(c)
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
    if (skipping && batch.results.some((r) => r.status === 'skipped' || !r.ok)) batch.letGo = true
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
    return contextHeader({ now: new Date(), held: heldNames(), ran: ex.ran, displays: ex.last?.screens || [], shown: ex.last?.n || 1, pointer: ex.focus, computer: name(), os: OS })
  }

  return { runLines, look, header, still, letGo, state: ex }
}
