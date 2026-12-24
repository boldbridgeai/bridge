// User-defined default model router, smart short/offline local routing, and autonomous agent
// handoff sequence when limits hit or the computer is offline. Pure, zero-side-effect rules shared
// by the server, the Settings UI, and unit tests.

export const MAX_CHAIN = 6
export const MAX_STEPS = 8
export const MODEL_ID = /^[a-z][\w-]*:\S{1,200}$/
export const STEP_KIND = /^[a-z][a-z0-9_-]{0,47}$/
const ACCOUNT_ID = /^[\w-]{1,64}$/
const AGENT_MODEL = /^[A-Za-z0-9][\w.:/@[\]-]{0,199}$/

export const DEFAULT_MODEL_ROUTER = Object.freeze({
  chain: Object.freeze([]),
  offlineLocal: true,
  localForShort: true,
  fastModel: null,
})

export const DEFAULT_HANDOFF_FLOW = Object.freeze({
  enabled: false,
  offlineToLocal: true,
  cooldownMin: 15,
  steps: Object.freeze([]),
})

export const isLocalModel = (id) => /^(ollama|lmstudio|bridge):/.test(String(id || ''))

export const hasCustomModelRouter = (raw) => !!raw && typeof raw === 'object' && !Array.isArray(raw)

const cleanModelId = (v) => {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return MODEL_ID.test(s) ? s : null
}

const clampInt = (v, min, max, fallback) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

export function normalizeModelRouter(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const list = Array.isArray(r.chain) ? r.chain : []
  const chain = [...new Set(list.map(cleanModelId).filter(Boolean))].slice(0, MAX_CHAIN)
  return {
    chain,
    offlineLocal: r.offlineLocal !== false,
    localForShort: r.localForShort !== false,
    fastModel: cleanModelId(r.fastModel),
  }
}

export function stepKey(step) {
  if (!step || typeof step !== 'object') return ''
  return `${String(step.kind || '').toLowerCase()}|${step.account || ''}|${step.model || ''}`
}

function cleanStep(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const kind = String(raw.kind || '').trim().toLowerCase()
  if (!STEP_KIND.test(kind) || kind === 'shell' || kind === 'cloud') return null
  const rawAcct = typeof raw.account === 'string' ? raw.account.trim() : ''
  const account = kind === 'chat' ? null : (ACCOUNT_ID.test(rawAcct) ? rawAcct : null)
  const rawModel = typeof raw.model === 'string' ? raw.model.trim() : ''
  let model = null
  if (rawModel && rawModel !== 'default') {
    if (kind === 'chat') model = MODEL_ID.test(rawModel) ? rawModel : null
    else model = AGENT_MODEL.test(rawModel) ? rawModel : null
  }
  return { kind, account, model }
}

export function normalizeHandoffFlow(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const seen = new Set()
  const steps = []
  for (const entry of Array.isArray(r.steps) ? r.steps : []) {
    const s = cleanStep(entry)
    if (!s) continue
    const k = stepKey(s)
    if (seen.has(k)) continue
    seen.add(k)
    steps.push(s)
    if (steps.length >= MAX_STEPS) break
  }
  return {
    enabled: r.enabled === true,
    offlineToLocal: r.offlineToLocal !== false,
    cooldownMin: clampInt(r.cooldownMin, 1, 240, 15),
    steps,
  }
}

// ---------- Limit and offline detection ----------
// Recognizes spend/usage/session/rate/quota limits (including org monthly spend limits) and
// network/offline errors from transcripts, previews, terminal output, or Error objects.
const LIMIT_PATTERNS = [
  { re: /\b(?:you(?:'ve| have)\s+)?hit\s+(?:your|the)\s+(org(?:anization)?'?s?\s+(?:monthly\s+|weekly\s+|daily\s+)?spend|monthly\s+spend|spend|session|5-hour|five[- ]hour|weekly|daily|monthly|usage|rate|plan|credit|token|message)\s+limit\b/i, windowGroup: 1 },
  { re: /\b(?:org(?:anization)?'?s?\s+)?monthly\s+spend\s+limit\b/i, window: "org's monthly spend" },
  { re: /\b(?:hit|reached)\s+(?:your|the)\s+spend\s+cap\b/i, window: 'spend' },
  { re: /\bspend\s+limit\s+(?:has\s+been\s+)?(?:reached|exceeded|hit)\b/i, window: 'spend' },
  { re: /\b(?:reached|exceeded)\s+(?:your|the|its)\s+(?:(org(?:anization)?'?s?\s+(?:monthly\s+)?spend|monthly\s+spend|spend|usage|rate|session|5-hour|weekly|daily|monthly|token|credit|plan|billing)\s+)?limit\b/i, windowGroup: 1 },
  { re: /\b(usage|rate|spend|credit|plan|session|5-hour|weekly|daily|monthly|token|billing)\s+limit\s+(?:has\s+been\s+)?(?:reached|exceeded|hit)\b/i, windowGroup: 1 },
  { re: /\b(?:exceeded\s+(?:your|the)\s+(?:current\s+)?)?quota\s+exceeded\b|\bexceeded\s+(?:your|the)\s+(?:current\s+)?quota\b|\binsufficient_quota\b/i, window: 'quota' },
  { re: /\bout\s+of\s+(credits|extra\s+usage|usage|quota)\b/i, windowGroup: 1 },
  { re: /\bcredit\s+balance\s+is\s+too\s+low\b|\bbilling\s+hard\s+limit\b/i, window: 'billing' },
  { re: /\bover\s+your\s+limit\s+for\s+now\b|\brate_limit_error\b/i, window: 'rate' },
  { re: /\b(?:http\s*429|status\s*429)\b[^\n]{0,60}\b(?:rate|limit|too\s+many\s+requests)\b|\btoo\s+many\s+requests\b[^\n]{0,40}\b(?:429|limit|try\s+again)\b/i, window: 'rate' },
]

const OFFLINE_PATTERNS = [
  /\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ENETDOWN|ERR_NETWORK|UND_ERR_CONNECT_TIMEOUT|getaddrinfo)\b/,
  /\bfetch\s+failed\b/i,
  /\bcould(?:n't| not)\s+(?:reach|connect(?:\s+to)?)\b/i,
  /\b(?:unable|failed)\s+to\s+connect\b/i,
  /\b(?:no\s+internet(?:\s+connection)?|network\s+error|network\s+is\s+unreachable|dns\s+lookup\s+failed|connection\s+refused|server\s+is\s+unreachable|api\s+is\s+unreachable)\b/i,
  /\b(?:you(?:'re| are)|device\s+is|computer\s+is|appears?\s+to\s+be)\s+offline\b/i,
  /^\s*(?:error\s*:\s*)?offline\s*[.!]?\s*$/i,
  /\b(?:network|connection|request)\s+(?:error|failed)\s*[:—-]\s*offline\b/i,
]

const RESET_RE = /(?:resets?\s+([^\n·•()]{1,60})|try\s+again\s+(?:at|in)\s+([^\n.]{1,60}))/i

function extractText(input) {
  if (typeof input === 'string') return input
  if (!input || typeof input !== 'object') return ''
  const parts = [input.message, input.code, input.name, input.cause?.message, input.cause?.code, input.cause?.name]
  return parts.filter(Boolean).join(' ')
}

export function detectLimitOrOffline(input) {
  const raw = extractText(input)
  if (!raw || !raw.trim()) return null
  const firstLine = raw.split('\n').map((l) => l.trim()).find(Boolean) || raw.trim()
  for (const p of LIMIT_PATTERNS) {
    const m = p.re.exec(raw)
    if (!m) continue
    const win = (p.windowGroup ? m[p.windowGroup] : p.window) || null
    const rm = RESET_RE.exec(raw)
    const resets = (rm?.[1] || rm?.[2] || '').trim().replace(/[.]+$/, '') || null
    return {
      kind: 'limit',
      reason: firstLine.slice(0, 220),
      window: win ? win.toLowerCase().trim() : null,
      resets,
    }
  }
  if (input && typeof input === 'object' && (input.code === 'unreachable' || input.code === 'offline')) {
    return { kind: 'offline', reason: firstLine.slice(0, 220), window: null, resets: null }
  }
  for (const re of OFFLINE_PATTERNS) {
    if (re.test(raw)) {
      return { kind: 'offline', reason: firstLine.slice(0, 220), window: null, resets: null }
    }
  }
  return null
}

// ---------- Autonomous agent handoff step selector ----------
const toSet = (x) => (x instanceof Set ? x : Array.isArray(x) ? new Set(x) : null)

function isCooled(cooledDown, key, now) {
  if (!cooledDown) return false
  if (cooledDown instanceof Set) return cooledDown.has(key)
  if (Array.isArray(cooledDown)) return cooledDown.includes(key)
  if (cooledDown instanceof Map) {
    const exp = cooledDown.get(key)
    return typeof exp === 'number' ? exp > now : !!exp
  }
  if (typeof cooledDown === 'object') {
    const exp = cooledDown[key]
    return typeof exp === 'number' ? exp > now : !!exp
  }
  return false
}

function accountAvailable(kind, acctId, available) {
  if (!acctId || !available?.accounts || !(kind in available.accounts)) return true
  const raw = available.accounts[kind]
  if (!raw) return true
  if (raw instanceof Set) return raw.has(acctId)
  if (Array.isArray(raw)) {
    return raw.some((x) => (typeof x === 'string' ? x === acctId : x && x.id === acctId && x.signedIn !== false))
  }
  return true
}

function effectiveAccount(kind, acct, defaultAccounts) {
  if (kind === 'chat') return null
  if (acct) return acct
  return defaultAccounts?.[kind] || null
}

function sameIdentity(step, cur, defaultAccounts) {
  if (!step || !cur || step.kind !== cur.kind) return false
  if (step.kind === 'chat') {
    if (step.model && cur.model) return step.model === cur.model
    return !step.model
  }
  const sa = effectiveAccount(step.kind, step.account, defaultAccounts)
  const ca = effectiveAccount(cur.kind, cur.account, defaultAccounts)
  if (sa !== ca) return false
  // Same agent and same account: only different if step explicitly requests a different model.
  if (step.model && cur.model && step.model !== cur.model) return false
  if (step.model && !cur.model) return false
  return true
}

// Deterministic selector choosing the next eligible step in flow.steps.
// Returns { step, mode: 'account' | 'handoff', reason, skipped } or
// { exhausted: true, tried, skipped, why }.
export function nextHandoffStep({ flow: rawFlow, current, tried = [], cooledDown = null, available = {}, offline = false, now = Date.now() } = {}) {
  const flow = normalizeHandoffFlow(rawFlow)
  const cur = current ? {
    kind: String(current.kind || '').trim().toLowerCase(),
    account: current.account ? String(current.account) : null,
    model: current.model ? String(current.model) : null,
  } : null
  const triedSet = new Set(tried instanceof Set ? tried : Array.isArray(tried) ? tried : [])
  const defaultAccounts = available?.defaultAccounts || {}
  if (cur?.kind) {
    triedSet.add(stepKey(cur))
    if (cur.kind !== 'chat') {
      const eff = effectiveAccount(cur.kind, cur.account, defaultAccounts)
      if (eff && eff !== cur.account) triedSet.add(stepKey({ ...cur, account: eff }))
      if (cur.account && cur.account === defaultAccounts[cur.kind]) triedSet.add(stepKey({ ...cur, account: null }))
    }
  }

  const agentsSet = toSet(available?.agents)
  const modelsSet = toSet(available?.models)
  const localModels = modelsSet ? [...modelsSet].filter(isLocalModel) : []
  const fallbackLocal = available?.localModel && (!modelsSet || modelsSet.has(available.localModel)) && isLocalModel(available.localModel)
    ? available.localModel
    : localModels[0] || null

  const skipped = []
  const steps = flow.steps

  // Find current position so sequence advances after it (wrapping to check earlier untried steps).
  let curIdx = -1
  if (cur?.kind) {
    curIdx = steps.findIndex((s) => sameIdentity(s, cur, defaultAccounts))
  }
  const ordered = curIdx >= 0 ? [...steps.slice(curIdx + 1), ...steps.slice(0, curIdx)] : [...steps]

  // Offline jump to local: prefer the first eligible local `chat` step in flow.steps, else the
  // available built-in/running local model if not already tried.
  if (offline && flow.offlineToLocal) {
    for (const rawStep of ordered) {
      if (rawStep.kind !== 'chat') { skipped.push({ step: rawStep, why: 'offline_cloud' }); continue }
      const resolvedModel = rawStep.model || fallbackLocal
      if (!resolvedModel || !isLocalModel(resolvedModel)) { skipped.push({ step: rawStep, why: 'not_local' }); continue }
      const step = { kind: 'chat', account: null, model: resolvedModel }
      const key = stepKey(step)
      const rawKey = stepKey(rawStep)
      if (sameIdentity(step, cur, defaultAccounts)) { skipped.push({ step, why: 'current' }); continue }
      if (triedSet.has(key) || triedSet.has(rawKey)) { skipped.push({ step, why: 'tried' }); continue }
      if (isCooled(cooledDown, key, now) || isCooled(cooledDown, rawKey, now)) { skipped.push({ step, why: 'cooldown' }); continue }
      if (modelsSet && !modelsSet.has(resolvedModel)) { skipped.push({ step, why: 'unavailable' }); continue }
      return { step, mode: 'handoff', reason: 'offline_local', skipped }
    }
    if (fallbackLocal) {
      const synth = { kind: 'chat', account: null, model: fallbackLocal }
      const key = stepKey(synth)
      if (!sameIdentity(synth, cur, defaultAccounts) && !triedSet.has(key) && !isCooled(cooledDown, key, now)) {
        return { step: synth, mode: 'handoff', reason: 'offline_local_fallback', skipped }
      }
    }
    return { exhausted: true, tried: [...triedSet], skipped, why: 'offline_no_local' }
  }

  if (!steps.length) return { exhausted: true, tried: [...triedSet], skipped, why: 'no_steps' }

  for (const rawStep of ordered) {
    const resolvedModel = rawStep.kind === 'chat'
      ? (rawStep.model || (modelsSet ? [...modelsSet][0] || null : null))
      : rawStep.model
    const step = { ...rawStep, model: resolvedModel }
    const key = stepKey(step)
    const rawKey = stepKey(rawStep)
    const effAcct = effectiveAccount(step.kind, step.account, defaultAccounts)
    const effKey = stepKey({ ...step, account: effAcct })

    if (sameIdentity(step, cur, defaultAccounts)) { skipped.push({ step, why: 'current' }); continue }
    if (triedSet.has(key) || triedSet.has(rawKey) || triedSet.has(effKey)) { skipped.push({ step, why: 'tried' }); continue }
    if (isCooled(cooledDown, key, now) || isCooled(cooledDown, rawKey, now) || isCooled(cooledDown, effKey, now)) { skipped.push({ step, why: 'cooldown' }); continue }

    if (step.kind === 'chat') {
      if (modelsSet && (!step.model || !modelsSet.has(step.model))) { skipped.push({ step, why: 'unavailable' }); continue }
    } else {
      if (agentsSet && !agentsSet.has(step.kind)) { skipped.push({ step, why: 'unavailable' }); continue }
      if (step.account && !accountAvailable(step.kind, step.account, available)) { skipped.push({ step, why: 'account_unavailable' }); continue }
    }

    const sameAgent = !!cur && step.kind === cur.kind && step.kind !== 'chat'
    const mode = sameAgent ? 'account' : 'handoff'
    const reason = sameAgent
      ? (effectiveAccount(step.kind, step.account, defaultAccounts) !== effectiveAccount(cur.kind, cur.account, defaultAccounts) ? 'account_switch' : 'model_switch')
      : (step.kind === 'chat' && isLocalModel(step.model) ? 'local_handoff' : 'agent_handoff')
    return { step, mode, reason, skipped }
  }

  return { exhausted: true, tried: [...triedSet], skipped, why: 'exhausted' }
}

// Builds a sensible default autonomous handoff sequence from what is installed and ready on this
// computer: multi-account CLI agents (each signed-in account in order), then other installed CLI
// agents, and finally a local model at the end for offline / last-resort fallback.
export function suggestHandoffSteps({ agents = [], accounts = [], models = [], localModel = null } = {}) {
  const out = []
  const seen = new Set()
  const add = (step) => {
    const s = cleanStep(step)
    if (!s) return
    const k = stepKey(s)
    if (seen.has(k) || out.length >= MAX_STEPS) return
    seen.add(k)
    out.push(s)
  }

  const acctByKind = new Map((Array.isArray(accounts) ? accounts : []).map((g) => [g.kind, g]))
  for (const raw of Array.isArray(agents) ? agents : []) {
    const a = typeof raw === 'string' ? { kind: raw } : raw
    if (!a?.kind || a.kind === 'shell' || a.kind === 'chat' || a.signedIn === false) continue
    const group = acctByKind.get(a.kind)
    const usable = group?.accounts?.filter((x) => x.signedIn !== false) || []
    if (usable.length > 1) {
      for (const acc of usable) add({ kind: a.kind, account: acc.id, model: null })
    } else if (usable.length === 1) {
      add({ kind: a.kind, account: usable[0].isDefault ? null : usable[0].id, model: null })
    } else {
      add({ kind: a.kind, account: null, model: null })
    }
  }

  const modelIdOf = (m) => (typeof m === 'string' ? m : m?.id || null)
  const loc = cleanModelId(localModel)
    || (Array.isArray(models) ? modelIdOf(models.find((m) => m?.builtin)) || modelIdOf(models.find((m) => isLocalModel(modelIdOf(m)))) : null)
  if (loc && isLocalModel(loc)) add({ kind: 'chat', account: null, model: loc })
  return out
}

// ---------- Auto in a chat (server/chatagent.js) ----------
// The model a chat picks for itself, turn by turn: your smartest model first, and when it can't
// answer (its limit, no connection, its provider busy or failing) the next at once, a model on this
// computer last. Only the models you reach now, so one on this computer is only there when it runs
// here (chatmodels.js lists the local model built in once it's downloaded and fits this computer).
export const AUTO = 'auto'
const AUTO_VIA = { 'sign-in': 0, key: 1, cloud: 2 }
const signIn = (m) => m?.via === 'sign-in' || String(m?.id || '').startsWith('cli:')
// A model in your Default Model Flow as Auto can use it now: its entry in the list, or, for a model
// a provider has that isn't in the list (typed by name), one with that provider's key (the same
// rule as server/modellist.js whyNot). null when it can't run here (not set up, not running, or a
// sign-in in a chat in a folder, whose one-shot mode has no tools).
function flowEntry(id, usable) {
  const m = usable.find((x) => x.id === id)
  if (m) return m
  const route = String(id || '').split(':')[0]
  if (isLocalModel(id) || route === 'cli' || !usable.some((x) => x.via === 'key' && String(x.id).split(':')[0] === route)) return null
  return { id, label: String(id).split(':').slice(1).join(':'), via: 'key' }
}
// The order Auto tries them in. With a Default Model Flow (chain), only it: its models that can run
// now, in its order, then, when it falls back to a model on this computer (offlineLocal), those that
// run here; never another of your models the flow leaves out. With none: a sign-in (Claude's first),
// a key's usual model, a cloud's, then a key's other models (so the next is another provider's
// before a second model of one at its limit), and the models on this computer after every other
// (when offlineLocal allows it, or when they're all you have). locals: the ones to try first among
// those on this computer (the local model built in and the one picked in Settings). project: a chat
// in a folder, which needs tools, which a sign-in's one-shot mode doesn't have. list: chatmodels.js
// models(), [{ id, via, more?, builtin? }]; the same entries back, in order.
export function autoOrder(list = [], { chain = [], project = false, locals = [], offlineLocal = true } = {}) {
  const usable = (Array.isArray(list) ? list : []).filter((m) => m?.id && !(project && signIn(m)))
  const rank = (m) => (m.id === 'cli:claude' ? -1 : (AUTO_VIA[m.via] ?? 1) + (m.more ? 3 : 0))
  const away = usable.map((m, i) => ({ m, i })).filter((x) => !isLocalModel(x.m.id)).sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).map((x) => x.m)
  const first = (Array.isArray(locals) ? locals : []).filter(Boolean)
  const at = (m) => { const i = first.indexOf(m.id); return i < 0 ? first.length + (m.builtin ? 1 : 0) : i }
  const here = usable.map((m, i) => ({ m, i })).filter((x) => isLocalModel(x.m.id)).sort((a, b) => at(a.m) - at(b.m) || a.i - b.i).map((x) => x.m)
  const flow = (Array.isArray(chain) ? chain : []).filter(Boolean)
  if (flow.length) {
    const own = flow.map((id) => flowEntry(id, usable)).filter(Boolean)
    return [...new Set([...own, ...(offlineLocal !== false ? here : [])])]
  }
  return [...new Set([...away, ...(offlineLocal !== false || !away.length ? here : [])])]
}

// The models in your Default Model Flow that Auto leaves out now, and why: [{ id, why }], why
// 'talk-only' (a sign-in, in a chat in a folder) or 'missing' (not set up or not running here;
// server/modellist.js whyNot says which). For Auto to say why when nothing answers.
export function autoLeftOut(list = [], { chain = [], project = false } = {}) {
  const all = (Array.isArray(list) ? list : []).filter((m) => m?.id)
  const usable = all.filter((m) => !(project && signIn(m)))
  return (Array.isArray(chain) ? chain : []).filter(Boolean).filter((id) => !flowEntry(id, usable))
    .map((id) => ({ id, why: project && (String(id).startsWith('cli:') || all.some((m) => m.id === id && signIn(m))) ? 'talk-only' : 'missing' }))
}

// A short, plain question, for your Default Model Flow's "local or fast model for short work"
// (localForShort): a few lines of plain words, no code, no pictures, no tools, nothing that asks for
// deep work (HEAVY_ASK), in a conversation that's still short. messages: the conversation before it.
const HEAVY_ASK = /\b(architect(?:ure)?|refactor|implement|debug|comprehensive|in-depth|deep\s+dive|step[- ]by[- ]step|analy[sz]e|design\s+a\s+system|build\s+an?\s+(?:app|service|api|tool)|review\s+this\s+(?:code|pr|diff|patch)|write\s+a\s+(?:long|detailed|full|complete|thorough))\b/i
export function isShortPlainAsk({ text = '', messages = [], hasTools = false, hasImages = false } = {}) {
  if (hasTools || hasImages) return false
  const s = String(text || '').trim()
  if (!s || s.length > 240 || s.includes('```') || s.split(/\r?\n/).length > 3 || HEAVY_ASK.test(s)) return false
  let chars = 0
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || typeof m !== 'object') continue
    if (m.role === 'tool' || (Array.isArray(m.calls) && m.calls.length)) return false
    chars += String(m.text || '').length
    if (chars > 4000) return false
  }
  return true
}

// The model Auto asks a short, plain question first (isShortPlainAsk), when your Default Model Flow
// says to (localForShort, on a flow you've set): the first model on this computer that runs here,
// else the flow's fast model when it can run now; null for neither. When it can't answer, Auto goes
// on down its order without a word (it's only quicker, not needed).
export function autoShort(list = [], { router = null, locals = [] } = {}) {
  if (!hasCustomModelRouter(router)) return null
  const r = normalizeModelRouter(router)
  if (!r.localForShort) return null
  const here = autoOrder(list, { locals, offlineLocal: true }).find((m) => isLocalModel(m.id))
  if (here) return here
  const usable = (Array.isArray(list) ? list : []).filter((m) => m?.id)
  return r.fastModel ? flowEntry(r.fastModel, usable) : null
}

// Why Auto went past a model, from what its call threw: { kind, resets }. kind: 'limit' (a usage,
// spend or rate limit; resets as it said, "4am", when it did), 'overload' (its provider too busy to
// answer now: HTTP 529, "overloaded"), 'offline' (it couldn't be reached) or 'error' (anything else
// it said).
const OVERLOADED = /\b(?:overloaded_error|server_overloaded|overloaded|at\s+capacity|http\s*529|status\s*529)\b/i
export function autoWhy(e) {
  const hit = detectLimitOrOffline(e?.said ? `${e.said} ${e.message || ''}` : e)
  if (e?.status === 429 || e?.code === 'limit' || hit?.kind === 'limit') return { kind: 'limit', resets: hit?.resets || null }
  const said = `${e?.message || ''} ${e?.cause?.message || ''}`
  if (e?.status === 529 || ([502, 503, 504].includes(e?.status) && /overload|capacity|busy/i.test(said)) || OVERLOADED.test(said)) return { kind: 'overload', resets: null }
  if (e?.code === 'unreachable' || e?.code === 'offline' || hit?.kind === 'offline') return { kind: 'offline', resets: null }
  return { kind: 'error', resets: null }
}
