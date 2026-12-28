// One name for each model, wherever one is shown or picked, and one row for each in a list of them.
// "claude-opus-5-6", "Claude Opus 5.6", "anthropic/claude-opus-5.6" and, while that's what it stands
// for, Claude Code's own "opus" are all "Opus 5.6"; the id is only ever in a title or a details line.
// No React and no translations in here, so the tests read it as it is (test/suites/one-picker.mjs).
import { agyParts } from './recommended.js'

const tx = (s) => s
const ALIAS = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable', best: tx('Best'), opusplan: 'Opus Plan', default: tx('Default') }
const LEVEL = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max' }
// A model name as a CLI takes it (server/models.js validModel).
export const VALID_MODEL = /^[A-Za-z0-9][\w.:/@[\]-]{0,99}$/

// What the server said, by id: names ("Gemini 4 Neon (High)") and what short names stand for now
// ("opus": "claude-opus-5-6"; server/models.js standsFor).
const NAMES = {}
const BEHIND = {}
export function learnNames({ labels = null, named = null, stands = null } = {}) {
  if (labels) Object.assign(NAMES, labels)
  for (const from of [stands, named]) if (from) for (const [k, v] of Object.entries(from)) if (k !== 'default') BEHIND[k] = v
}

const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : w)
// Words whose capitals aren't just the first letter.
const WORDS = {
  gpt: 'GPT', oss: 'OSS', glm: 'GLM', deepseek: 'DeepSeek', smollm: 'SmolLM', olmo: 'OLMo', lfm: 'LFM', codellama: 'Code Llama', chatgpt: 'ChatGPT',
  tinyllama: 'TinyLlama', starcoder: 'StarCoder', xai: 'xAI', openrouter: 'OpenRouter', ai: 'AI', vl: 'VL', moe: 'MoE', opus: 'Opus',
}
// What says how the file was made or that it's the newest, never which model it is.
const NOISE = /^(latest|gguf|mlx|awq|gptq|bf16|fp16|f16|it|hf|\d+bit|i?q\d+(_\w+)*|v\d+:\d+)$/i
const word = (w) => {
  const low = w.toLowerCase()
  if (WORDS[low]) return WORDS[low]
  if (/^o\d/.test(low)) return low // OpenAI's o3, o4
  if (/^\d+(\.\d+)?[bm]$/.test(low) || /^[a-z]\d+(\.\d+)?b?$/.test(low)) return low.toUpperCase() // 20B, V4, K3.1, E4B
  if (/^\d+x\d+b$/.test(low)) return low.replace('b', 'B')
  const m = /^([a-z]{2,})(\d+(?:\.\d+)*)$/.exec(low) // llama3.2, gemma3
  if (m) return `${WORDS[m[1]] || cap(m[1])} ${m[2]}`
  return cap(w)
}
// A name from an id, for a model nobody has named: "llama3.2:3b" is Llama 3.2 3B.
// Amazon Bedrock's ids: where it runs and who made it before the name, its version after it
// ("us.meta.llama4-maverick-17b-instruct-v1:0").
const BEDROCK = /^(?:(?:us|us-gov|eu|apac|ap|ca|jp|au|global)\.)?(ai21|amazon|anthropic|cohere|deepseek|google|meta|minimax|mistral|moonshot|moonshotai|nvidia|openai|qwen|writer|zai)\.(?=[a-z])/i
export function prettyModel(id) {
  const all = String(id || '')
  const segs = all.split('/')
  let tail = segs[segs.length - 1]
  if (/^auto$/i.test(tail) && segs.length > 1) return `${word(segs[segs.length - 2])} Auto`
  const maker = BEDROCK.exec(tail)
  if (maker) tail = (/^deepseek$/i.test(maker[1]) ? 'deepseek-' : '') + tail.slice(maker[0].length).replace(/(?:-v?\d+)?:\d+$/i, '')
  const free = /:free$/i.test(tail)
  tail = tail.replace(/:free$/i, '').replace(/[-:._]i?q\d+(_[a-z0-9]+)+$/i, '') // (and how it was made smaller: Q4_K_M)
  let parts = tail.split(/[-:\s]+|_(?=[a-z])/i).filter(Boolean).filter((p) => !NOISE.test(p))
  // The day or month it was made: 20250929, 2026-05-12, 05-2026.
  parts = parts.filter((p) => !/^20\d{6}$/.test(p))
  const n = parts.length
  if (n > 3 && /^20\d\d$/.test(parts[n - 3]) && /^\d\d$/.test(parts[n - 2]) && /^\d\d$/.test(parts[n - 1])) parts = parts.slice(0, -3)
  else if (n > 2 && /^(0\d|1[0-2])$/.test(parts[n - 2]) && /^20\d\d$/.test(parts[n - 1])) parts = parts.slice(0, -2)
  if (!parts.length) return all
  const out = parts.map(word)
  // "GPT-6.3 Astra", "GLM-5.4", "GPT-OSS 20B": these are written with a hyphen.
  if (/^(GPT|GLM)$/.test(out[0]) && out[1]) out.splice(0, 2, `${out[0]}-${out[1] === '4O' ? '4o' : out[1]}`)
  if (/^o\d$/.test(out[0])) return out.join('-').toLowerCase() + (free ? ' (free)' : '') // ("o3-pro", "o4-mini")
  return out.join(' ') + (free ? ' (free)' : '')
}
// A name given for a model (a CLI's list, a provider's, the catalog's), said as the rest are: no
// maker before it, and an id made readable.
export function cleanName(label) {
  let s = String(label || '').trim()
  s = s.replace(/^[A-Z][\w .&-]{1,24}: (?=\S)/, '') // OpenRouter's "Anthropic: Claude Opus 5.6"
  if (!/\s/.test(s) && !/[A-Z]/.test(s) && /[-:/.\d]/.test(s)) return modelLabel(s)
  s = s.replace(/^Claude (?=(Opus|Sonnet|Haiku|Fable)\b)/, '')
  return s.replace(/^(GPT-\d[\d.]*)-(?=[A-Z])/, '$1 ')
}

const CLAUDE = /(?:^|[./:])claude-(opus|sonnet|haiku|fable)-(\d+)(?:[-.](\d{1,2}))?(?:-(low|medium|high|xhigh|max))?(?:[-@]\d{8})?(?:-v\d+(?::\d+)?)?$/i
const CLAUDE_OLD = /(?:^|[./:])claude-(\d+)(?:[-.](\d))?-(opus|sonnet|haiku)(?:[-@]\d{8})?(?:-v\d+(?::\d+)?)?$/i
export function modelLabel(m, labels = null) {
  if (!m) return ALIAS.default
  if (labels?.[m]) return cleanName(labels[m])
  if (NAMES[m]) return cleanName(NAMES[m])
  const wide = /\[1m\]$/i.test(m) ? ' 1M' : ''
  const base = String(m).replace(/\[1m\]$/i, '')
  const short = base.toLowerCase()
  if (BEHIND[short] && short !== 'default' && short !== 'best') return modelLabel(BEHIND[short]) + wide
  if (ALIAS[short]) return ALIAS[short] + wide
  let x = CLAUDE.exec(base)
  if (x) return `${cap(x[1].toLowerCase())} ${x[2]}${x[3] ? `.${x[3]}` : ''}${x[4] ? ` (${LEVEL[x[4].toLowerCase()]})` : ''}${wide}`
  x = CLAUDE_OLD.exec(base)
  if (x) return `${cap(x[3].toLowerCase())} ${x[1]}${x[2] ? `.${x[2]}` : ''}${wide}`
  x = /^gemini-pro-orchestrator(?:-(.+))?$/i.exec(base)
  if (x) return `Orchestrator (${x[1] ? cap(x[1]) : 'Carbon'})`
  // (Antigravity CLI's: the level at the end of the id.)
  x = /^((?:gemini|gpt-oss)-[\w.-]+?)-(low|medium|high|xhigh|max)$/i.exec(base)
  if (x) return `${prettyModel(x[1])} (${LEVEL[x[2].toLowerCase()]})`
  return prettyModel(base) + wide
}
// A model of a chat's ("openai:gpt-6.3-astra", /api/chat/models): its name, from what it's listed as.
export function chatModelName(x) {
  if (!x) return ''
  const slug = String(x.id || '').replace(/^[a-z][\w-]*:/i, '')
  const label = String(x.label || '').trim()
  return label && label !== slug ? cleanName(label) : modelLabel(slug)
}

// Ids listed side by side (Usage), each by its name: { id: name }, with the id after the name of any
// two that share one (a dated id and the same model's plain one).
export function namesFor(ids) {
  const names = ids.map((id) => modelLabel(id))
  return Object.fromEntries(ids.map((id, i) => [id, names.filter((n) => n === names[i]).length > 1 ? `${names[i]} (${id})` : names[i]]))
}

// ---------- One row for each model ----------
// A row: { id: what's sent for it, name, ids: every id it goes by (its short name, its levels),
// group: { id, label, icon, brand } in a long list from several makers, sub: the id, when two rows
// have one name }.
const FAMILY = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(\[1m\])?$/i
const version = (id) => { const m = FAMILY.exec(id); return m ? Number(m[2]) * 100 + Number(m[3] || 0) : -1 }
function claudeRows(models, { stands = null, cloud = false } = {}, on = []) {
  const rows = new Map()
  const families = []
  for (const m of models) {
    const wide = /\[1m\]$/i.test(m) ? '[1m]' : ''
    const short = m.replace(/\[1m\]$/i, '').toLowerCase()
    // Through a cloud, the short names are the ones that work, whatever they stand for there.
    if (cloud && FAMILY.test(m) && !on.includes(m)) continue
    const full = ALIAS[short] ? (stands?.[short] ? `${stands[short]}${wide}` : null) : null
    const id = full || m
    const had = rows.get(id)
    if (had) { if (!had.ids.includes(m)) had.ids.push(m); continue }
    const family = (FAMILY.exec(id)?.[1] || short).toLowerCase()
    if (!families.includes(family)) families.push(family)
    rows.set(id, { id: cloud ? m : id, name: modelLabel(id), ids: [...new Set([id, m])], family })
  }
  // The newest of each kind first.
  return [...rows.values()].sort((a, b) => families.indexOf(a.family) - families.indexOf(b.family) || version(b.id) - version(a.id))
}
// Antigravity CLI lists a model once for each level ("gemini-4-neon-high"): one row, its level beside it.
function agyRows(models, labels) {
  const rows = new Map()
  for (const m of models) {
    const { base, level } = agyParts(m)
    const name = labels?.[m] ? cleanName(labels[m]).replace(/\s*\((?:Low|Medium|High|XHigh|Max)\)$/i, '') : modelLabel(base, labels)
    const had = rows.get(base)
    if (had) { had.ids.push(m); if (level && had.id === base) had.id = m } else rows.set(base, { id: m, base, name, ids: [...new Set([base, m])] })
  }
  return [...rows.values()]
}
const MAKERS = {
  anthropic: ['Anthropic', 'anthropic'], openai: ['OpenAI', 'openai'], google: ['Google Gemini', 'gemini'], gemini: ['Google Gemini', 'gemini'], xai: ['xAI', 'xai'],
  mistral: ['Mistral', 'mistral'], deepseek: ['DeepSeek', 'deepseek'], meta: ['Meta', 'meta'], 'meta-llama': ['Meta', 'meta'], cohere: ['Cohere', 'cohere'], openrouter: ['OpenRouter', 'openrouter'],
  groq: ['Groq', 'groq'], together: ['Together AI', 'together'], fireworks: ['Fireworks AI', 'fireworks'], bedrock: ['AWS Bedrock', 'bedrock'], azure: ['Azure OpenAI', 'azure'],
  vertex: ['Google Vertex AI', 'vertex'], ollama: ['Ollama', 'ollama'], moonshot: ['Moonshot AI', 'moonshot'], zai: ['Z.ai', 'zai'],
}
function makerOf(kind, id) {
  if (kind === 'agy') {
    if (/^gemini-pro-orchestrator/i.test(id)) return { id: 'orchestrator', label: tx('Orchestrator'), icon: 'gemini', order: 2 }
    if (/^gemini-4/i.test(id)) return { id: 'gemini4', label: 'Gemini 4', icon: 'gemini', order: 0 }
    if (/^gemini-/i.test(id)) return { id: 'gemini', label: 'Gemini', icon: 'gemini', order: 1 }
    if (/^claude-/i.test(id)) return { id: 'claude', label: 'Claude', icon: 'anthropic', order: 3 }
    if (/^(gpt-|o[1-9]\b|chatgpt)/i.test(id)) return { id: 'openai', label: 'OpenAI', icon: 'openai', order: 4 }
    if (/^grok-/i.test(id)) return { id: 'xai', label: 'xAI', icon: 'xai', order: 5 }
    return { id: 'other', label: tx('Other'), icon: null, order: 9 }
  }
  const at = String(id).indexOf('/')
  if (at < 1) return null
  const raw = id.slice(0, at).toLowerCase()
  const hit = MAKERS[raw]
  return hit ? { id: raw, label: hit[0], icon: hit[1], order: 1 } : { id: raw, label: cap(raw), icon: null, order: 5 }
}
// Two models with one name (a dated copy of the other, say): each says its id, so they can be told apart.
function apart(rows) {
  const seen = new Map()
  for (const r of rows) seen.set(`${r.group?.id || ''} ${r.name}`, (seen.get(`${r.group?.id || ''} ${r.name}`) || 0) + 1)
  return rows.map((r) => (seen.get(`${r.group?.id || ''} ${r.name}`) > 1 ? { ...r, sub: r.id } : r))
}
const searchOf = (r, ...more) => [r.name, ...r.ids, r.group?.label, ...more].filter(Boolean).join(' ').toLowerCase()

// An agent's models. info: { models, labels, stands, cloud } (/api/agent-models/:kind, or a running
// agent's /model). on: ids that must have a row, though they aren't listed (one typed by name).
export function agentRows(kind, info = {}, on = []) {
  const models = [...new Set([...(info.models || []), ...on].filter((m) => m && m !== 'default'))]
  let rows = kind === 'claude' ? claudeRows(models, info, on)
    : kind === 'agy' ? agyRows(models, info.labels)
    : models.map((m) => ({ id: m, name: modelLabel(m, info.labels), ids: [m] }))
  // From several makers: each under its own name.
  const makers = rows.map((r) => makerOf(kind, r.base || r.id))
  if (rows.length > 5 && makers.every(Boolean) && new Set(makers.map((g) => g.id)).size > 1) {
    const first = new Map()
    makers.forEach((g, i) => { if (!first.has(g.id)) first.set(g.id, i) })
    rows = rows.map((r, i) => ({ ...r, group: makers[i] })).sort((a, b) => a.group.order - b.group.order || first.get(a.group.id) - first.get(b.group.id))
  }
  return apart(rows).map((r) => ({ ...r, search: searchOf(r) }))
}
// The row an id is, by any of its names. (Antigravity CLI's at a level it doesn't list: by its model.)
export function rowOf(rows, id) {
  if (!id) return null
  return rows.find((r) => r.ids.includes(id)) || rows.find((r) => r.base && r.base === agyParts(id).base) || null
}
// What to start an agent on a row's model with: as it is, but for Antigravity CLI, whose id carries the level.
export function modelToStart(kind, id, level, models = []) {
  if (kind !== 'agy' || !id) return id
  const { base, level: own } = agyParts(id)
  if (own && (!level || level === own)) return id
  return models.find((m) => m === `${base}-${level}`) || (own ? id : models.find((m) => agyParts(m).base === base)) || id
}

// The models of a chat with any model, a provider at a time. items: /api/chat/models. Each on this
// computer has local: true; one a coding agent can run on says which (agents: ['claude', …]). Only what
// can be used now: a sign-in nobody can vouch for (unsure) is left out, unless it's in use (keep).
export function chatRows(items = [], keep = []) {
  const first = new Map()
  const rows = (items || []).filter((x) => x?.id && (!x.unsure || keep.includes(x.id))).map((x) => {
    const route = x.route || String(x.id).split(':')[0]
    const signIn = x.via === 'sign-in' || route === 'cli'
    const local = x.via === 'local' || x.local === true
    const group = signIn ? { id: 'cli', label: tx('Your sign-ins'), icon: null } : { id: route, label: String(x.provider || route).replace(/, on this computer$/, ''), icon: route }
    if (!first.has(group.id)) first.set(group.id, first.size)
    const r = { id: x.id, name: chatModelName(x), ids: [x.id], group, local, via: x.via || null, note: x.note || null, here: x.here || null, agents: Array.isArray(x.agents) && x.agents.length ? x.agents : null, off: !!x.off, sub: signIn ? String(x.provider || '') || null : null }
    return { ...r, search: searchOf(r, x.provider, x.label) }
  })
  rows.sort((a, b) => first.get(a.group.id) - first.get(b.group.id))
  return apart(rows.map((r) => ({ ...r }))).map((r, i) => ({ ...r, sub: rows[i].sub || r.sub || null }))
}
// Rows with every word typed in them, the names that start with it first.
export function searchRows(rows, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return rows
  const hits = rows.filter((r) => words.every((w) => r.search.includes(w)))
  const head = (r) => (r.name.toLowerCase().startsWith(words[0]) ? 0 : r.name.toLowerCase().includes(words[0]) ? 1 : 2)
  return hits.map((r, i) => ({ r, i })).sort((a, b) => head(a.r) - head(b.r) || a.i - b.i).map((x) => x.r)
}
// A model Bridge AI answers with, by its id ("openai:gpt-5"), when no list says its name.
export const nameOfId = (id) => modelLabel(String(id || '').split(':').slice(1).join(':') || String(id || ''))
