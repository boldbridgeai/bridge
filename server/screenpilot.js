// Screen Pilot: fast, multi-model screen control with Dry-run / Safe / Drive modes,
// live mid-task steering, Esc×2 kill-switch, and command-level risk gating.
//
// Security invariant: live screen capture and OS input ALWAYS flow through Bridge AI's
// existing remote.js guardrails (windowkey / relay proof / agentNeeds / agentReady /
// Bridge AI Screen helper) — never bypassing privilege isolation.

import crypto from 'node:crypto'
import { KEYS, plainName } from '../shared/remote.js'
import {
  PILOT_MODES,
  PILOT_SYSTEM_PROMPT,
  LineParser,
  KillSwitch,
  classifyAction,
  shouldGateAction,
  frameChanged,
  describeCommand,
} from '../shared/screenpilot.js'

const MAX_SESSIONS = 20
const MAX_TURNS_CAP = 12
const BUTTONS = { left: 0, middle: 1, right: 2 }
const MODS = {
  cmd: 'MetaLeft', command: 'MetaLeft', meta: 'MetaLeft', super: 'MetaLeft',
  win: 'MetaLeft', windows: 'MetaLeft', ctrl: 'ControlLeft', control: 'ControlLeft',
  alt: 'AltLeft', option: 'AltLeft', opt: 'AltLeft', shift: 'ShiftLeft',
}
const NAMED = {
  enter: 'Enter', return: 'Enter', tab: 'Tab', space: 'Space', backspace: 'Backspace',
  delete: 'Delete', del: 'Delete', escape: 'Escape', esc: 'Escape', home: 'Home', end: 'End',
  pageup: 'PageUp', pagedown: 'PageDown', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft',
  right: 'ArrowRight', arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight', insert: 'Insert', capslock: 'CapsLock', minus: 'Minus', '-': 'Minus',
  equal: 'Equal', '=': 'Equal', '[': 'BracketLeft', ']': 'BracketRight', '\\': 'Backslash',
  ';': 'Semicolon', "'": 'Quote', '`': 'Backquote', ',': 'Comma', comma: 'Comma', '.': 'Period',
  period: 'Period', '/': 'Slash', slash: 'Slash',
}

function keyCodesOf(keys) {
  const parts = String(keys || '').trim().split(/\s*\+\s*/).filter(Boolean)
  const mods = []
  let key = null
  for (const raw of parts) {
    const k = raw.toLowerCase()
    const code = MODS[k] || NAMED[k] || (/^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : /^[0-9]$/.test(k) ? `Digit${k}` : /^f([1-9]|1[0-2])$/.test(k) ? k.toUpperCase() : null)
    if (!code || !Object.hasOwn(KEYS, code)) throw new Error(`Unknown key "${plainName(raw, 20)}".`)
    if (MODS[k]) { if (!mods.includes(code)) mods.push(code) }
    else if (key) throw new Error('Only one non-modifier key per press.')
    else key = code
  }
  if (!mods.length && !key) throw new Error('Missing key name.')
  return [...mods, ...(key ? [key] : [])]
}

const pressKey = (codes) => [
  ...codes.map((code) => ({ t: 'key', code, down: true, gap: 10 })),
  ...[...codes].reverse().map((code) => ({ t: 'key', code, down: false, gap: 10 })),
]

function commandToInputSteps(cmd) {
  const button = BUTTONS[cmd.button] ?? 0
  if (cmd.do === 'click') {
    const n = Math.min(3, Math.max(1, Number(cmd.clicks) || 1))
    const steps = [{ t: 'move', x: cmd.x, y: cmd.y, gap: 30 }]
    for (let i = 0; i < n; i++) steps.push({ t: 'down', b: button, x: cmd.x, y: cmd.y, gap: 40 }, { t: 'up', b: button, x: cmd.x, y: cmd.y, gap: n > 1 ? 70 : 12 })
    return steps
  }
  if (cmd.do === 'move') return [{ t: 'move', x: cmd.x, y: cmd.y }]
  if (cmd.do === 'drag') {
    const steps = [{ t: 'move', x: cmd.from_x, y: cmd.from_y, gap: 30 }, { t: 'down', b: button, x: cmd.from_x, y: cmd.from_y, gap: 80 }]
    for (let i = 1; i <= 10; i++) {
      steps.push({
        t: 'move',
        x: Math.round(cmd.from_x + ((cmd.to_x - cmd.from_x) * i) / 10),
        y: Math.round(cmd.from_y + ((cmd.to_y - cmd.from_y) * i) / 10),
        gap: 25,
      })
    }
    steps.push({ t: 'up', b: button, x: cmd.to_x, y: cmd.to_y, gap: 30 })
    return steps
  }
  if (cmd.do === 'type') {
    const s = String(cmd.text || '').slice(0, 2000)
    return [...s.matchAll(/[\s\S]{1,24}/gu)].map((m) => ({ t: 'text', s: m[0], gap: 25 }))
  }
  if (cmd.do === 'key') {
    const codes = keyCodesOf(cmd.keys)
    const n = Math.min(20, Math.max(1, Number(cmd.repeat) || 1))
    const steps = []
    for (let i = 0; i < n; i++) steps.push(...pressKey(codes), { t: 'wait', ms: 30 })
    return steps
  }
  if (cmd.do === 'scroll') {
    const d = cmd.direction
    const n = Math.min(20, Math.max(1, Number(cmd.amount) || 3))
    const one = { dx: d === 'left' ? -120 : d === 'right' ? 120 : 0, dy: d === 'up' ? -120 : d === 'down' ? 120 : 0 }
    const steps = [{ t: 'move', x: cmd.x, y: cmd.y, gap: 30 }]
    for (let i = 0; i < n; i++) steps.push({ t: 'wheel', x: cmd.x, y: cmd.y, ...one, gap: 20 })
    return steps
  }
  if (cmd.do === 'wait') {
    const ms = Math.round(Math.min(10, Math.max(0.1, Number(cmd.seconds) || 1)) * 1000)
    return [{ t: 'wait', ms }]
  }
  return []
}

// Deterministic scripted output for zero-key Demo mode (lets anyone inspect dry-run overlays
// and Safe-mode approval gating without an API key or real OS input).
function demoScriptFor(prompt, mode) {
  const goal = plainName(prompt, 80) || 'Preview screen plan'
  const lines = [
    `annotate 260 140 Search / command bar`,
    `click 260 140 -- Search / command bar`,
    `type ${goal.slice(0, 48)} -- Goal input`,
    `annotate 760 220 Primary action button`,
    `click 760 220 -- Primary action button`,
  ]
  if (mode === 'safe') {
    lines.push('key cmd+w -- Close current tab (high-risk confirmation demo)')
  }
  lines.push(`done ${mode === 'dry-run' ? 'Dry-run plan ready — no real clicks or keys were sent.' : 'Demo sequence completed safely.'}`)
  return lines.join('\n')
}

export function makeScreenPilot({
  remote,
  chatModels,
  thisName = () => 'This computer',
  fromWindow = () => false,
  asker = () => null,
  os = 'mac',
  stepDelayMs = 0,
}) {
  const sessions = new Map() // id -> internal session
  const OS = os === 'mac' ? 'macOS' : os === 'windows' ? 'Windows' : 'Linux'

  function pruneOld() {
    if (sessions.size <= MAX_SESSIONS) return
    const sorted = [...sessions.values()].sort((a, b) => a.createdAt - b.createdAt)
    for (const s of sorted) {
      if (sessions.size <= MAX_SESSIONS) break
      if (['done', 'stopped', 'error'].includes(s.state)) sessions.delete(s.id)
    }
  }

  function snapshot(s) {
    if (!s) return null
    return {
      id: s.id,
      prompt: s.prompt,
      mode: s.mode,
      model: s.model,
      computer: thisName(),
      state: s.state,
      turn: s.turn,
      maxTurns: s.maxTurns,
      screenSize: s.screenSize,
      steps: s.steps,
      overlays: s.overlays,
      steers: s.steers,
      pendingConfirm: s.pendingConfirm,
      summary: s.summary,
      stopReason: s.stopReason,
      error: s.error,
      createdAt: new Date(s.createdAt).toISOString(),
      updatedAt: new Date(s.updatedAt).toISOString(),
      endedAt: s.endedAt ? new Date(s.endedAt).toISOString() : null,
    }
  }

  async function models() {
    const out = [
      { id: 'demo', label: 'Demo (dry-run, no key)', provider: 'Bridge AI', via: 'demo', sees: true },
    ]
    if (!chatModels?.models) return out
    const list = await chatModels.models().catch(() => [])
    const checks = await Promise.all(list.map(async (m) => ({ m, sees: chatModels.canSee ? await chatModels.canSee(m.id).catch(() => false) : false })))
    for (const { m, sees } of checks) {
      if (sees) out.push({ id: m.id, label: m.label, provider: m.provider, via: m.via, sees: true })
    }
    return out
  }

  function finishSession(s, state, { summary = null, stopReason = null, error = null } = {}) {
    if (['done', 'stopped', 'error'].includes(s.state)) return
    s.state = state
    if (summary != null) s.summary = summary
    if (stopReason != null) s.stopReason = stopReason
    if (error != null) s.error = error
    s.pendingConfirm = null
    s.endedAt = Date.now()
    s.updatedAt = s.endedAt
    if (s.resolveConfirm) { const fn = s.resolveConfirm; s.resolveConfirm = null; fn(false) }
    if (s.sid) {
      const sid = s.sid
      s.sid = null
      try { remote.agentEnd(sid, stopReason || (state === 'done' ? 'turn' : 'stopped')) } catch { /* already ended */ }
    }
  }

  async function runSession(s) {
    let prevFrame = null
    let staticTurns = 0
    const isDemo = s.model === 'demo'

    try {
      while (s.turn < s.maxTurns) {
        if (s.killSwitch.killed || s.abort.signal.aborted) {
          finishSession(s, 'stopped', { stopReason: s.killSwitch.reason || 'stopped' })
          return
        }
        s.turn += 1
        s.state = 'thinking'
        s.updatedAt = Date.now()

        let w = s.screenSize.w
        let h = s.screenSize.h
        let dataUrl = null

        if (!isDemo && s.sid) {
          const shot = await remote.agentStill(s.sid, { screen: s.screen, region: null })
          w = shot.w || w
          h = shot.h || h
          s.screenSize = { w, h }
          const diff = frameChanged(prevFrame, shot.data)
          if (prevFrame && !diff.changed && !s.pendingSteers.length) {
            staticTurns += 1
            if (staticTurns >= 2) {
              finishSession(s, 'done', { summary: 'Screen stopped changing — finished.' })
              return
            }
          } else {
            staticTurns = 0
          }
          prevFrame = shot.data
          dataUrl = `data:${shot.type || 'image/jpeg'};base64,${shot.data}`
        }

        let responseText = ''
        if (isDemo) {
          if (stepDelayMs > 0) await new Promise((r) => setTimeout(r, stepDelayMs))
          responseText = demoScriptFor(s.prompt, s.mode)
        } else {
          const historyLines = s.steps.slice(-12).map((st) => `- [${st.status}] ${st.description}`)
          const steerLines = s.pendingSteers.splice(0).map((st) => `User live steering: ${st.text}`)
          const userText = [
            `Goal: ${s.prompt}`,
            `Computer: ${thisName()} (${OS}), screen ${w}x${h}, mode: ${s.mode}.`,
            historyLines.length ? `Recent steps:\n${historyLines.join('\n')}` : null,
            steerLines.length ? steerLines.join('\n') : null,
            'Emit the next 1 to 4 commands (one per line) using norm1000 coordinates, or `done <summary>`.',
          ].filter(Boolean).join('\n\n')
          const messages = [{ role: 'user', text: userText, ...(dataUrl ? { images: [dataUrl] } : {}) }]
          const res = await chatModels.reply(s.model, messages, {
            system: PILOT_SYSTEM_PROMPT,
            signal: s.abort.signal,
            noTools: true,
            feature: 'screen-pilot',
          })
          responseText = String(res?.text || '')
        }

        if (s.killSwitch.killed || s.abort.signal.aborted) {
          finishSession(s, 'stopped', { stopReason: s.killSwitch.reason || 'stopped' })
          return
        }

        const parser = new LineParser({ width: w, height: h, defaultSpace: 'norm1000' })
        const cmds = [...parser.push(responseText), ...parser.flush()]
        if (!cmds.length) {
          finishSession(s, 'done', { summary: responseText.trim().slice(0, 240) || 'No further actions.' })
          return
        }

        for (const cmd of cmds) {
          if (s.killSwitch.killed || s.abort.signal.aborted) {
            finishSession(s, 'stopped', { stopReason: s.killSwitch.reason || 'stopped' })
            return
          }
          if (cmd.do === 'done') {
            finishSession(s, 'done', { summary: cmd.summary || 'Completed.' })
            return
          }

          const cls = classifyAction(cmd)
          const gate = shouldGateAction(s.mode, cls)
          const stepId = `st-${++s.seq}`
          const desc = describeCommand(cmd)
          const step = {
            id: stepId,
            turn: s.turn,
            cmd,
            label: cmd.label || '',
            description: desc,
            risk: cls.risk,
            riskReason: cls.reason,
            status: gate === 'block' ? 'blocked' : gate === 'preview' ? 'planned' : gate === 'confirm' ? 'confirm' : 'acting',
            at: new Date().toISOString(),
          }
          s.steps.push(step)

          if (cmd.x != null && cmd.y != null) {
            s.overlays.push({
              id: stepId,
              x: cmd.x,
              y: cmd.y,
              norm: cmd.norm || { x: Math.round((cmd.x / Math.max(1, w)) * 1000), y: Math.round((cmd.y / Math.max(1, h)) * 1000) },
              label: cmd.label || desc,
              kind: cmd.do,
              risk: cls.risk,
              status: step.status,
            })
            if (s.overlays.length > 24) s.overlays.shift()
          }
          s.updatedAt = Date.now()

          if (gate === 'block') continue
          if (gate === 'preview' || cmd.do === 'annotate') {
            step.status = 'planned'
            continue
          }

          if (gate === 'confirm') {
            s.state = 'confirm'
            s.pendingConfirm = { stepId, cmd, description: desc, risk: cls.risk, reason: cls.reason }
            s.updatedAt = Date.now()
            const approved = await new Promise((resolve) => { s.resolveConfirm = resolve })
            s.pendingConfirm = null
            if (s.killSwitch.killed || s.abort.signal.aborted) {
              step.status = 'rejected'
              finishSession(s, 'stopped', { stopReason: s.killSwitch.reason || 'stopped' })
              return
            }
            if (!approved) {
              step.status = 'rejected'
              s.updatedAt = Date.now()
              continue
            }
            step.status = 'approved'
          }

          s.state = 'acting'
          s.updatedAt = Date.now()

          if (isDemo) {
            // Demo mode never injects real OS input even in Safe/Drive mode.
            step.status = 'executed'
            continue
          }

          const inputSteps = commandToInputSteps(cmd)
          if (inputSteps.length && s.sid) {
            const r = await remote.agentInput(s.sid, inputSteps)
            if (r?.paused != null) {
              step.status = 'skipped'
              finishSession(s, 'stopped', { stopReason: 'user-input', summary: `Paused because someone at ${thisName()} used the mouse or keyboard.` })
              return
            }
            if (r?.ended) {
              step.status = 'skipped'
              finishSession(s, 'stopped', { stopReason: 'ended' })
              return
            }
          }
          step.status = 'executed'
          s.updatedAt = Date.now()
        }

        if (isDemo) {
          finishSession(s, 'done', { summary: 'Demo sequence finished.' })
          return
        }
      }

      finishSession(s, 'done', { summary: `Reached ${s.maxTurns} turns.` })
    } catch (e) {
      if (s.killSwitch.killed || s.abort.signal.aborted) {
        finishSession(s, 'stopped', { stopReason: s.killSwitch.reason || 'stopped' })
        return
      }
      finishSession(s, 'error', { error: e?.message || 'Screen Pilot failed.' })
    }
  }

  async function start(body = {}, req = null) {
    const prompt = String(body.prompt || '').trim().slice(0, 1200)
    if (!prompt) throw Object.assign(new Error('Tell Screen Pilot what to do.'), { status: 400 })
    const mode = PILOT_MODES.includes(body.mode) ? body.mode : 'dry-run'
    const model = String(body.model || 'demo').trim() || 'demo'
    const maxTurns = Math.min(MAX_TURNS_CAP, Math.max(1, Math.round(Number(body.maxTurns) || 6)))
    const screen = typeof body.screen === 'string' && body.screen ? body.screen.slice(0, 80) : null
    const isDemo = model === 'demo'

    let sid = null
    if (!isDemo) {
      const who = req ? asker(req) : null
      const here = !who && (req ? fromWindow(req) : false)
      if (!who && !here) {
        throw Object.assign(new Error(`Screen Pilot needs the Bridge AI app window on ${thisName()}, or a paired device through the relay.`), { status: 403, code: 'window' })
      }
      if (who && !who.person) {
        throw Object.assign(new Error('Only a person at a paired Bridge AI app may start Screen Pilot.'), { status: 403, code: 'person' })
      }
      let from
      if (here) {
        const need = await remote.agentNeeds?.(null)
        if (need) throw Object.assign(new Error(need.why || 'Screen control is not ready here.'), { status: 403, code: need.code })
        from = { here: true }
      } else {
        const nonce = typeof body.screenNonce === 'string' ? body.screenNonce.slice(0, 100) : null
        const hand = typeof body.hand === 'string' ? body.hand.slice(0, 100) : null
        if (nonce && remote.agentTicket) {
          const t = remote.agentTicket(who, 'screen-pilot', nonce)
          if (!t) throw Object.assign(new Error(`${thisName()} checks again before Screen Pilot may use its screen.`), { status: 403, code: 'ready' })
          from = { who, pw: t.pw, ask: t.ask }
        } else if (hand && remote.agentReady) {
          const r = await remote.agentReady(who, { pane: 'screen-pilot', agent: 'Screen Pilot', hand })
          if (!r?.ok) throw Object.assign(new Error(r?.why || 'Screen control is not allowed.'), { status: 403, code: r?.code || 'denied' })
          const t = remote.agentTicket?.(who, 'screen-pilot', r.nonce)
          from = { who, pw: t?.pw || null, ask: !!t?.ask }
        } else {
          const need = await remote.agentNeeds?.(who)
          if (need) throw Object.assign(new Error(need.why || 'Screen control is not allowed.'), { status: 403, code: need.code })
          from = { who, pw: null, ask: false }
        }
      }
      sid = remote.agentBegin({
        pane: `pilot:${crypto.randomBytes(6).toString('hex')}`,
        name: `Screen Pilot (${mode})`,
        task: plainName(prompt, 160),
        from,
      })
    }

    const id = `sp-${crypto.randomBytes(6).toString('hex')}`
    const now = Date.now()
    const s = {
      id,
      prompt,
      mode,
      model,
      screen,
      sid,
      maxTurns,
      turn: 0,
      seq: 0,
      state: 'thinking',
      screenSize: { w: 1280, h: 800 },
      steps: [],
      overlays: [],
      steers: [],
      pendingSteers: [],
      pendingConfirm: null,
      resolveConfirm: null,
      summary: null,
      stopReason: null,
      error: null,
      killSwitch: new KillSwitch(),
      abort: new AbortController(),
      createdAt: now,
      updatedAt: now,
      endedAt: null,
      donePromise: null,
    }
    sessions.set(id, s)
    pruneOld()
    s.donePromise = runSession(s)
    return snapshot(s)
  }

  function get(id) {
    const s = sessions.get(String(id || ''))
    if (!s) throw Object.assign(new Error('Screen Pilot session not found.'), { status: 404 })
    return snapshot(s)
  }

  function list() {
    return [...sessions.values()].sort((a, b) => b.createdAt - a.createdAt).map(snapshot)
  }

  function steer(id, { text } = {}) {
    const s = sessions.get(String(id || ''))
    if (!s) throw Object.assign(new Error('Screen Pilot session not found.'), { status: 404 })
    const clean = String(text || '').trim().slice(0, 600)
    if (!clean) throw Object.assign(new Error('Steering note is empty.'), { status: 400 })
    if (['done', 'stopped', 'error'].includes(s.state)) {
      throw Object.assign(new Error('This Screen Pilot session has already ended.'), { status: 409 })
    }
    const entry = { text: clean, at: new Date().toISOString() }
    s.steers.push(entry)
    s.pendingSteers.push(entry)
    s.updatedAt = Date.now()
    return snapshot(s)
  }

  function confirm(id, { approve } = {}) {
    const s = sessions.get(String(id || ''))
    if (!s) throw Object.assign(new Error('Screen Pilot session not found.'), { status: 404 })
    if (s.state !== 'confirm' || !s.resolveConfirm) {
      throw Object.assign(new Error('No step is waiting for confirmation.'), { status: 409 })
    }
    const fn = s.resolveConfirm
    s.resolveConfirm = null
    fn(approve === true)
    return snapshot(s)
  }

  function stop(id, { reason = 'stopped' } = {}) {
    const s = sessions.get(String(id || ''))
    if (!s) throw Object.assign(new Error('Screen Pilot session not found.'), { status: 404 })
    s.killSwitch.trigger(String(reason || 'stopped'))
    s.abort.abort()
    finishSession(s, 'stopped', { stopReason: String(reason || 'stopped') })
    return snapshot(s)
  }

  function onRemoteEnd({ id, why } = {}) {
    for (const s of sessions.values()) {
      if (s.sid && s.sid === id) {
        s.sid = null
        s.killSwitch.trigger(why || 'remote-ended')
        s.abort.abort()
        finishSession(s, 'stopped', { stopReason: why || 'remote-ended' })
      }
    }
  }

  // Internal helper for tests awaiting completion of a session.
  const waitFor = (id) => sessions.get(String(id || ''))?.donePromise || Promise.resolve()

  return { models, start, get, list, steer, confirm, stop, onRemoteEnd, waitFor }
}
