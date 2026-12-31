// Autonomous agent auto-handoff engine: when an active agent hits a usage/spend/rate limit or
// loses network connectivity and cfg.handoffFlow.enabled is true, automatically continues the work
// on the next eligible step in the user's handoff sequence (another account on the same agent,
// another coding agent CLI with a full Bridge AI handover, or a local model via Any model).
//
// Anti-loop guarantees:
//   - Lineage tracking (lineageByPane) propagates the set of tried steps from each pane to the new
//     pane that replaces it, so a multi-hop chain (step 1 -> step 2 -> step 3) never loops back.
//   - Cooldown map (cooldownByStep) remembers steps that hit a limit for flow.cooldownMin minutes.
//   - Trigger deduplication (seenTrigger) ensures a single limit event only fires once.
//   - When every step is exhausted, the lineage is marked exhausted so Needs You surfaces it with
//     the list of tried steps instead of retrying forever.
//   - The latest 20 events are kept in <data>/auto-handoffs.json.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DATA, dataFile as defaultDataFile, ensureDir, writeFileAtomic } from './paths.js'
import { adapter as defaultAdapter, installed as defaultInstalled } from './agents.js'
import * as defaultAccounts from './accounts.js'
import { isLocal } from './localhome.js'
import * as defaultChatModels from './chatmodels.js'
import { nameOfId } from '../src/models.js'
import * as defaultLlm from './llm.js'
import { transcript as defaultTranscript, preview as defaultPreview, readsLog as defaultReadsLog } from './transcripts.js'
import * as defaultQueue from './queue.js'
import * as defaultNotify from './notify.js'
import {
  normalizeHandoffFlow,
  detectLimitOrOffline,
  nextHandoffStep,
  stepKey,
  isLocalModel,
} from '../shared/router.js'

const MAX_HISTORY = 20
// eslint-disable-next-line no-control-regex
const plain = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '').replace(/\r/g, '')

export function makeAutoHandoff({
  getCfg,
  rt,
  handoff,
  restartAgent,
  findAgent,
  pushFleet = () => {},
  installed = defaultInstalled,
  adapter = defaultAdapter,
  accounts = defaultAccounts,
  chatModels = defaultChatModels,
  llm = defaultLlm,
  transcript = defaultTranscript,
  preview = defaultPreview,
  readsLog = defaultReadsLog,
  queue = defaultQueue,
  notify = defaultNotify,
  dataFile = defaultDataFile,
  spaceOf = async () => null,
  now = () => Date.now(),
} = {}) {
  const historyFile = () => dataFile('auto-handoffs.json')
  let history = null
  const loadHistory = () => {
    if (history) return history
    try {
      const d = JSON.parse(fs.readFileSync(historyFile(), 'utf8'))
      history = Array.isArray(d) ? d.slice(0, MAX_HISTORY) : []
    } catch { history = [] }
    return history
  }
  const record = (ev) => {
    const list = loadHistory()
    const item = { id: `ah-${crypto.randomBytes(4).toString('hex')}`, at: new Date(now()).toISOString(), ...ev }
    history = [item, ...list].slice(0, MAX_HISTORY)
    try {
      const f = historyFile()
      ensureDir(path.dirname(f) || DATA)
      writeFileAtomic(f, JSON.stringify(history, null, 2) + '\n')
    } catch { /* keep in memory */ }
    return item
  }

  const lineageByPane = new Map() // paneId -> { id, tried: Set<string>, triedLabels: string[], hops, exhausted, why, trigger, reason }
  const cooldownByStep = new Map() // stepKey -> expiresAtMs
  const inFlight = new Set() // paneId currently switching/handing off
  const seenTrigger = new Map() // paneId -> triggerKey already handled
  const checkedScreen = new Map() // paneId -> seq last screen-checked (for terminal-only agents)

  const cfgOf = () => (typeof getCfg === 'function' ? getCfg() : getCfg) || {}
  const flowOf = () => normalizeHandoffFlow(cfgOf().handoffFlow)

  async function availability() {
    const [inst, groups, mods, built] = await Promise.all([
      Promise.resolve().then(() => installed()).catch(() => []),
      Promise.resolve().then(() => accounts.list()).catch(() => []),
      Promise.resolve().then(() => chatModels.models()).catch(() => []),
      Promise.resolve().then(() => llm.current()).catch(() => null),
    ])
    const agents = new Set((inst || []).map((x) => x.kind))
    const accountsMap = {}
    const defaultAccounts = {}
    const accountLabels = new Map()
    for (const g of groups || []) {
      const list = Array.isArray(g.accounts) ? g.accounts : []
      accountsMap[g.kind] = list.filter((x) => x.signedIn !== false).map((x) => x.id)
      const def = list.find((x) => x.isDefault) || list[0]
      if (def) defaultAccounts[g.kind] = def.id
      for (const x of list) accountLabels.set(x.id, x.label || x.id)
    }
    const modelIds = (mods || []).map((m) => m.id)
    const models = new Set(modelIds)
    const modelLabels = new Map((mods || []).map((m) => [m.id, m.label || m.id]))
    const localModel = (built && models.has(built) ? built : null)
      || modelIds.find((id) => isLocalModel(id))
      || null
    return {
      agents,
      accounts: accountsMap,
      defaultAccounts,
      models,
      localModel,
      accountLabels,
      modelLabels,
    }
  }

  // A space with its own account stays on it: only steps on the accounts chosen for that space (or
  // the one the agent is on, on another model) and models on this computer are left. stays: the
  // account's name when that left any out, for saying so.
  async function flowIn(a, flow) {
    const own = await Promise.resolve().then(() => spaceOf(a)).catch(() => null)
    if (!own) return { flow, stays: null }
    const on = Object.fromEntries(Object.entries(own).filter(([, x]) => !x.problem).map(([k, x]) => [k, x.id]))
    if (a.accountId && own[a.kind]) on[a.kind] = a.accountId
    const steps = flow.steps.map((s) => {
      if (s.kind === 'chat') return isLocalModel(s.model) ? s : null
      return on[s.kind] && (!s.account || s.account === on[s.kind]) ? { ...s, account: on[s.kind] } : null
    }).filter(Boolean)
    const mine = own[a.kind] || Object.values(own)[0]
    return { flow: { ...flow, steps }, stays: steps.length < flow.steps.length ? (a.accountId && own[a.kind] && accounts.nameOf?.(a.kind, a.accountId)) || mine.label : null }
  }

  const describeStep = (s, av) => {
    if (!s) return ''
    if (s.kind === 'chat') {
      const ml = s.model ? (av?.modelLabels?.get(s.model) || nameOfId(s.model)) : 'Any model'
      return isLocalModel(s.model) ? `${ml} (local)` : ml
    }
    const base = adapter(s.kind)?.label || s.kind
    const acct = s.account ? (av?.accountLabels?.get(s.account) || s.account) : null
    return [base, acct, s.model].filter(Boolean).join(' · ')
  }

  const stepObj = (s, av) => (s ? {
    kind: s.kind,
    account: s.account || null,
    accountLabel: s.account ? (av?.accountLabels?.get(s.account) || s.account) : null,
    model: s.model || null,
    label: describeStep(s, av),
  } : null)

  // Inspect an agent to see if it stopped at a limit or offline error.
  async function detectAgentFailure(a) {
    if (!a || a.cloud || a.shellTab || a.kind === 'shell' || !a.paneId) return null
    if (a.status === 'blocked') return null
    const canInspect = a.status === 'done' || a.status === 'idle' || a.status === 'working'
    if (!canInspect) return null

    // 1) Transcript structured limit/offline detection (covers Claude Code, Codex, chat, agy, etc.,
    // including "stuck weekly limit" where Claude's screen still shows it working).
    if (a.sessionId && readsLog(a.kind)) {
      try {
        const t = transcript(a, 6)
        if (t?.limit) {
          const hit = detectLimitOrOffline(t.limit.text || '')
          return {
            kind: t.limit.kind || hit?.kind || 'limit',
            text: t.limit.text || hit?.reason || 'Usage limit reached',
            at: t.limit.at || null,
            source: 'transcript',
          }
        }
      } catch { /* unread */ }
    }

    // 2) For agents that finished (not still working), inspect preview / terminal tail.
    if (a.status !== 'done') return null
    try {
      const p = preview(a)
      if (p?.text && p.text.length < 500) {
        const hit = detectLimitOrOffline(p.text)
        if (hit) return { kind: hit.kind, text: hit.reason, at: p.ts || null, source: 'preview' }
      }
    } catch { /* none */ }

    if (!readsLog(a.kind) && rt?.read) {
      const seq = a.seq ?? 0
      if (checkedScreen.get(a.paneId) !== seq) {
        checkedScreen.set(a.paneId, seq)
        try {
          const tail = plain(await rt.read(a.paneId, 25)).split('\n').map((l) => l.trim()).filter(Boolean).slice(-8).join('\n')
          const hit = detectLimitOrOffline(tail)
          if (hit) return { kind: hit.kind, text: hit.reason, at: null, source: 'screen' }
        } catch { /* unreadable */ }
      }
    }
    return null
  }

  function currentOf(a) {
    return {
      kind: a.kind,
      account: a.accountId || null,
      model: a.model || null,
    }
  }

  function getLineage(paneId) {
    return lineageByPane.get(paneId) || {
      id: `lin-${crypto.randomBytes(4).toString('hex')}`,
      tried: new Set(),
      triedLabels: [],
      hops: 0,
      exhausted: false,
      why: null,
      trigger: null,
      reason: null,
    }
  }

  const pruneCooldowns = (t) => {
    for (const [k, exp] of cooldownByStep) if (exp <= t) cooldownByStep.delete(k)
  }

  const markCooldown = (cur, av, flow, t) => {
    const exp = t + flow.cooldownMin * 60_000
    const keys = [stepKey(cur)]
    if (cur.kind !== 'chat') {
      const def = av?.defaultAccounts?.[cur.kind] || null
      if (!cur.account && def) keys.push(stepKey({ ...cur, account: def }))
      if (cur.account && cur.account === def) keys.push(stepKey({ ...cur, account: null }))
      if (cur.model) keys.push(stepKey({ kind: cur.kind, account: cur.account, model: null }))
      if (cur.model && cur.account === def) keys.push(stepKey({ kind: cur.kind, account: null, model: null }))
    }
    for (const k of keys) if (k) cooldownByStep.set(k, exp)
  }

  async function previewFor({ current, offline = false, tried = [] } = {}) {
    const flow = flowOf()
    const av = await availability()
    const cur = current && typeof current === 'object' ? {
      kind: current.kind || null,
      account: current.account || null,
      model: current.model || null,
    } : null
    const t = now()
    pruneCooldowns(t)
    const decision = nextHandoffStep({ flow, current: cur, tried, cooledDown: cooldownByStep, available: av, offline, now: t })
    return {
      enabled: flow.enabled,
      current: cur?.kind ? stepObj(cur, av) : null,
      offline: !!offline,
      next: decision.step ? { step: stepObj(decision.step, av), mode: decision.mode, reason: decision.reason } : null,
      exhausted: !!decision.exhausted,
      why: decision.why || null,
    }
  }

  async function previewNext(paneId, { offline = false } = {}) {
    const a = await findAgent(paneId)
    const { flow, stays } = await flowIn(a, flowOf())
    const av = await availability()
    const cur = currentOf(a)
    const lin = getLineage(paneId)
    const t = now()
    pruneCooldowns(t)
    const decision = nextHandoffStep({ flow, current: cur, tried: lin.tried, cooledDown: cooldownByStep, available: av, offline, now: t })
    return {
      enabled: flow.enabled,
      current: stepObj(cur, av),
      offline: !!offline,
      lineage: { id: lin.id, hops: lin.hops, tried: [...lin.tried], triedLabels: [...lin.triedLabels], exhausted: lin.exhausted },
      next: decision.step ? { step: stepObj(decision.step, av), mode: decision.mode, reason: decision.reason } : null,
      exhausted: !!decision.exhausted,
      why: (decision.exhausted && stays && 'space_account') || decision.why || null,
      ...(stays ? { stays } : {}),
    }
  }

  async function executeFor(a, hit, { force = false } = {}) {
    const whole = flowOf()
    if (!force && !whole.enabled) return { skipped: 'disabled' }
    if (inFlight.has(a.paneId)) return { skipped: 'in_flight' }
    const { flow, stays } = await flowIn(a, whole)

    const t = now()
    pruneCooldowns(t)
    const av = await availability()
    const cur = currentOf(a)
    const lin = getLineage(a.paneId)
    const fromInfo = stepObj(cur, av)

    // Record the failing step in lineage and cooldown so we never return to it.
    const curKey = stepKey(cur)
    lin.tried.add(curKey)
    if (cur.kind !== 'chat') {
      const def = av.defaultAccounts?.[cur.kind] || null
      if (!cur.account && def) lin.tried.add(stepKey({ ...cur, account: def }))
      if (cur.account && cur.account === def) lin.tried.add(stepKey({ ...cur, account: null }))
    }
    if (!lin.triedLabels.includes(fromInfo.label)) lin.triedLabels.push(fromInfo.label)
    markCooldown(cur, av, flow, t)

    const offline = hit.kind === 'offline'
    const decision = nextHandoffStep({
      flow,
      current: cur,
      tried: lin.tried,
      cooledDown: cooldownByStep,
      available: av,
      offline,
      now: t,
    })

    if (decision.exhausted || !decision.step) {
      lin.exhausted = true
      lin.why = stays ? 'space_account' : decision.why || 'exhausted'
      lin.stays = stays
      lin.trigger = hit.kind
      lin.reason = hit.text || 'Usage limit reached'
      lineageByPane.set(a.paneId, lin)
      const ev = record({
        paneId: a.paneId,
        toPaneId: null,
        lineageId: lin.id,
        from: fromInfo,
        to: null,
        mode: null,
        trigger: hit.kind,
        reason: hit.text || 'Usage limit reached',
        status: 'exhausted',
        tried: [...lin.triedLabels],
        error: null,
      })
      Promise.resolve().then(() => notify?.send?.({
        kind: 'needs-you',
        title: `${fromInfo.label} needs you`,
        body: stays ? `${hit.text || 'Usage limit reached'}. This space stays on ${stays}, so it wasn't moved to another account. Open it to choose.` : `Auto-handoff ran out of options after ${lin.triedLabels.join(' → ')}. ${hit.text || ''}`.trim(),
        paneId: a.paneId,
        tag: `autohandoff-exhausted-${a.paneId}`,
      })).catch(() => {})
      pushFleet()
      return { status: 'exhausted', event: ev, decision }
    }

    const step = decision.step
    const toInfo = stepObj(step, av)
    inFlight.add(a.paneId)
    lin.tried.add(stepKey(step))
    if (!lin.triedLabels.includes(toInfo.label)) lin.triedLabels.push(toInfo.label)
    try {
      let out
      if (decision.mode === 'account' && a.kind !== 'chat') {
        const acct = step.account || av.defaultAccounts?.[a.kind] || undefined
        out = await restartAgent(a, {
          ...(acct ? { account: acct } : {}),
          ...(step.model ? { model: step.model } : {}),
        })
        if (out?.paneId) queue.add(out.paneId, 'Continue from where you stopped.', { now: true }) // (before what's held for it)
      } else {
        out = await handoff.go(a.paneId, {
          to: step.kind,
          account: step.account || undefined,
          model: step.model || undefined,
          note: 'Continue from where the previous agent stopped.',
          close: true,
          force: true,
        })
      }

      const newPaneId = out?.paneId || null
      lin.hops++
      lin.exhausted = false
      lineageByPane.delete(a.paneId)
      seenTrigger.delete(a.paneId)
      checkedScreen.delete(a.paneId)
      if (newPaneId) lineageByPane.set(newPaneId, lin)

      const ev = record({
        paneId: a.paneId,
        toPaneId: newPaneId,
        lineageId: lin.id,
        from: fromInfo,
        to: toInfo,
        mode: decision.mode,
        trigger: hit.kind,
        reason: hit.text || (offline ? 'Offline' : 'Usage limit reached'),
        status: 'switched',
        tried: [...lin.triedLabels],
        error: null,
      })
      Promise.resolve().then(() => notify?.send?.({
        kind: 'handoff',
        title: `Handed off to ${toInfo.label}`,
        body: `${fromInfo.label} hit ${offline ? 'a network error' : 'a limit'}: continuing automatically on ${toInfo.label}.`,
        paneId: newPaneId || a.paneId,
        tag: `autohandoff-${lin.id}`,
      })).catch(() => {})
      pushFleet()
      return { status: 'switched', paneId: newPaneId, mode: decision.mode, event: ev, decision }
    } catch (e) {
      lineageByPane.set(a.paneId, lin)
      const ev = record({
        paneId: a.paneId,
        toPaneId: null,
        lineageId: lin.id,
        from: fromInfo,
        to: toInfo,
        mode: decision.mode,
        trigger: hit.kind,
        reason: hit.text || 'Usage limit reached',
        status: 'failed',
        tried: [...lin.triedLabels],
        error: String(e?.message || e).slice(0, 240),
      })
      pushFleet()
      return { status: 'failed', error: e.message, event: ev, decision }
    } finally {
      inFlight.delete(a.paneId)
    }
  }

  async function observe(fleet) {
    const flow = flowOf()
    if (!flow.enabled || !fleet || fleet.down) return []
    const agents = Array.isArray(fleet.agents) ? fleet.agents : []
    // Clean up state for panes that no longer exist.
    const live = new Set(agents.map((a) => a.paneId))
    for (const k of seenTrigger.keys()) if (!live.has(k)) seenTrigger.delete(k)
    for (const k of checkedScreen.keys()) if (!live.has(k)) checkedScreen.delete(k)
    for (const k of lineageByPane.keys()) if (!live.has(k) && !inFlight.has(k)) lineageByPane.delete(k)

    const results = []
    for (const a of agents) {
      // (One on a model of this computer's has no limit to hit, and needs no connection.)
      if (inFlight.has(a.paneId) || isLocal(a.accountId)) continue
      const hit = await detectAgentFailure(a)
      if (!hit) continue
      const trigKey = `${a.paneId}|${a.seq ?? 0}|${hit.at || ''}|${hit.text || ''}`
      if (seenTrigger.get(a.paneId) === trigKey) continue
      seenTrigger.set(a.paneId, trigKey)
      results.push(await executeFor(a, hit))
    }
    return results
  }

  async function trigger(paneId, { offline = false, reason = null, force = true } = {}) {
    const a = await findAgent(paneId)
    const hit = {
      kind: offline ? 'offline' : 'limit',
      text: reason || (offline ? 'Network unreachable (offline)' : 'Usage limit reached'),
      at: new Date(now()).toISOString(),
      source: 'manual',
    }
    return executeFor(a, hit, { force })
  }

  const exhaustedOf = (paneId) => {
    const lin = lineageByPane.get(paneId)
    if (!lin?.exhausted) return null
    return {
      exhausted: true,
      why: lin.why,
      ...(lin.stays ? { stays: lin.stays } : {}),
      trigger: lin.trigger,
      reason: lin.reason,
      tried: [...lin.tried],
      triedLabels: [...lin.triedLabels],
    }
  }

  const recent = () => [...loadHistory()]

  const clearState = () => {
    lineageByPane.clear()
    cooldownByStep.clear()
    seenTrigger.clear()
    checkedScreen.clear()
    inFlight.clear()
  }

  return { observe, trigger, previewNext, previewFor, exhaustedOf, recent, availability, clearState }
}
