// The local models built into Bridge AI: curated US open-source models (Google Gemma 4, OpenAI
// GPT-OSS, Meta Llama & Muse Glimmer, Microsoft Phi-4, NVIDIA Nemotron, IBM Granite) plus any GGUF
// model you choose to download from Hugging Face, run by llama.cpp's llama-server (MIT), which
// comes with the desktop app for each platform and chip (scripts/llama.js fetches the pinned build
// at build time; desktop/stage.js puts it in, and the Mac app signs it). Nothing happens until you
// ask for it:
//   A model is downloaded only when you click Download in Settings › Model Providers (or where
//   Tidy what I say needs it), never at setup or start: from Hugging Face, resumable, checked
//   against its SHA-256 before it gets its name, with room for it checked first, as speech models
//   are (speech.js). Hugging Face search/lookup runs only when you search or inspect a repo.
//   llama-server starts the first time something asks the model: a process of its own, so loading
//   the model and writing an answer never run on the server's thread, on 127.0.0.1 with a key made
//   up for that run and handed over in its environment, not on its command line (by default it
//   answers any web page that asks). It stays loaded a while after its last answer (letgo.js: 5
//   minutes unless Settings › About & Updates › What Bridge AI Uses says otherwise), then stops and
//   gives its memory back. One that stops mid-answer is started again, once.
//   One model at a time: asked for another, the one loaded finishes and makes way.
// Offered only where it can run (fit()): a build for this platform and chip that loads here (macOS
// 13.3 or later; glibc 2.34 on Linux x64, 2.38 on Linux Arm), and for each model the memory it needs
// and, for the larger ones, a GPU llama.cpp can use. The one recommended is the best tier pick for
// this computer's memory and GPU (recommend()); you can pick any other runnable model or download
// another GGUF from Hugging Face. The Docker image and a server run from a checkout have no build,
// so they don't offer it (scripts/llama.js fetches one for a checkout). What it's used for is
// decided elsewhere (index.js, modeljobs.js): edit by voice and Tidy what I say, and with Auto,
// short jobs when it's downloaded; once it's downloaded, every model list offers it as "on this
// computer".
// BRIDGE_LLAMA_SERVER (tests, or a checkout's own build): the llama-server to run.
// BRIDGE_LLM_MODELS (tests): a JSON file of { id: { files } } standing in for the real file's name,
// size and checksum. BRIDGE_MODELS_URL (tests): where models and HF API calls go instead of Hugging Face.
// BRIDGE_LLM_IDLE_MS (tests): how long it stays loaded after its last answer, whatever the setting.
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, execFile } from 'node:child_process'
import { DATA, ROOT, NODE, ensureDir, writeFileAtomic } from './paths.js'
import { machine, freeBytes, atLeast } from './machine.js'
import { downloadError } from './speech.js'
import { placeEn } from '../shared/places.js'
import * as letGo from './letgo.js'

// Curated US open-source models across hardware tiers (8 GB CPU/GPU through 96 GB+ workstations),
// smallest memory tier first. Each is pinned to a verified Hugging Face commit revision, exact byte
// size, and LFS SHA-256 checksum, and runs on llama.cpp b11960+.
//   active: billions of parameters at work per token (governs speed on MoE & dense models).
//   memGB: system memory needed beside Bridge AI, the OS and a meeting's speech model.
//   gpu: true where a GPU llama.cpp can use is needed for practical speed.
//   pick: tier champion recommended by recommend() for machines at that capacity.
//   reasoningEffort: true for models (OpenAI GPT-OSS) whose Jinja template takes reasoning_effort.
export const MODELS = [
  // ---------- 8 GB tier (runs on CPU or GPU) ----------
  {
    id: 'gemma-4-e2b', label: 'Gemma 4 E2B', by: 'Google', license: 'Apache-2.0', mb: 2841, billions: 5.1, active: 2.3, context: 131072, memGB: 8, gpu: false, pick: true,
    note: 'Fast and faithful; runs well even without a GPU',
    repo: 'ggml-org/gemma-4-E2B-it-GGUF', rev: '6938c58e698502037401a5f19f6905f2fb2f7dee',
    files: [{ name: 'gemma-4-E2B-it-Q4_0.gguf', bytes: 2841481184, sha256: '8e30dff3ac4c8434c49a7036fa15564bdbb6044e42bf04550bf1a096ad7e6a52' }],
  },
  {
    id: 'llama-3.2-3b', label: 'Llama 3.2 3B', by: 'Meta', license: 'Llama 3.2', mb: 2019, billions: 3.2, active: 3.2, context: 131072, memGB: 8, gpu: false,
    note: 'Lightest download; quick rewrites and chat on any 8 GB machine',
    repo: 'bartowski/Llama-3.2-3B-Instruct-GGUF', rev: '5ab33fa94d1d04e903623ae72c95d1696f09f9e8',
    files: [{ name: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf', bytes: 2019377696, sha256: '6c1a2b41161032677be168d354123594c0e6e67d2b9227c84f296ad037c728ff' }],
  },
  {
    id: 'granite-4.2-3b', label: 'Granite 4.2 3B', by: 'IBM', license: 'Apache-2.0', mb: 2244, billions: 3.7, active: 3.7, context: 131072, memGB: 8, gpu: false,
    note: 'Compact Apache-2.0 model tuned for summaries and tool use',
    repo: 'ibm-granite/granite-4.2-3b-GGUF', rev: 'c40945d71cd90f249a56985e8155551a9188dc30',
    files: [{ name: 'granite-4.2-3b-Q4_K_M.gguf', bytes: 2244011552, sha256: 'e0406663965846ae22a403456eb826ccce5f450840491f71952f18a7cb78e7d5' }],
  },
  {
    id: 'phi-4-mini', label: 'Phi-4 Mini', by: 'Microsoft', license: 'MIT', mb: 2492, billions: 3.8, active: 3.8, context: 131072, memGB: 8, gpu: false,
    note: 'MIT-licensed compact model strong on structured instructions and logic',
    repo: 'unsloth/Phi-4-mini-instruct-GGUF', rev: '78eb92a46fc37e6b524df991ed9aca9bc6aa7b80',
    files: [{ name: 'Phi-4-mini-instruct-Q4_K_M.gguf', bytes: 2491874272, sha256: '88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a' }],
  },

  // ---------- 16 GB GPU tier ----------
  {
    id: 'gemma-4-e4b', label: 'Gemma 4 E4B', by: 'Google', license: 'Apache-2.0', mb: 4591, billions: 8, active: 4.5, context: 131072, memGB: 16, gpu: true, pick: true,
    note: 'Balanced speed and writing quality for 16 GB computers with a GPU',
    repo: 'ggml-org/gemma-4-E4B-it-GGUF', rev: 'a69f018d7678a2b9f5e705f8903d6fb29b9b25dc',
    files: [{ name: 'gemma-4-E4B-it-Q4_0.gguf', bytes: 4590807392, sha256: 'a555b900214b477d8880e7832e0b8925e139b0159640036b09fe472b6f2097f2' }],
  },
  {
    id: 'llama-3.1-8b', label: 'Llama 3.1 8B', by: 'Meta', license: 'Llama 3.1', mb: 4921, billions: 8, active: 8, context: 131072, memGB: 16, gpu: true,
    note: 'Dependable Meta 8B workhorse for everyday writing and chat',
    repo: 'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF', rev: 'bf5b95e96dac0462e2a09145ec66cae9a3f12067',
    files: [{ name: 'Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf', bytes: 4920739232, sha256: '7b064f5842bf9532c91456deda288a1b672397a54fa729aa665952863033557c' }],
  },
  {
    id: 'granite-4.2-8b', label: 'Granite 4.2 8B', by: 'IBM', license: 'Apache-2.0', mb: 5348, billions: 8.8, active: 8.8, context: 131072, memGB: 16, gpu: true,
    note: 'Apache-2.0 8B model built for business writing and summarization',
    repo: 'ibm-granite/granite-4.2-8b-GGUF', rev: '40810e10af3567962da08f06a982d795f4238bd5',
    files: [{ name: 'granite-4.2-8b-Q4_K_M.gguf', bytes: 5347917952, sha256: '16a9369d0805f80b7377d25d87f937a90c05dc04ad79173a52001e42c9aab311' }],
  },
  {
    id: 'gemma-4-12b', label: 'Gemma 4 12B', by: 'Google', license: 'Apache-2.0', mb: 7220, billions: 11.9, active: 11.9, context: 262144, memGB: 16, gpu: true,
    note: 'Stronger dense Gemma 4 with 256K context for deeper local writing',
    repo: 'ggml-org/gemma-4-12B-it-GGUF', rev: '501d13dba70e3c02b1b12c78fd9e6b08ad413960',
    files: [{ name: 'gemma-4-12B-it-Q4_0.gguf', bytes: 7219673216, sha256: '3712b9bd32cae83a22f67ee7a4466d8d7a4f21646ac8a07d19bf9418e8767a70' }],
  },

  // ---------- 24 GB GPU tier ----------
  {
    id: 'phi-4', label: 'Phi-4 14B', by: 'Microsoft', license: 'MIT', mb: 8383, billions: 14.7, active: 14.7, context: 16384, memGB: 24, gpu: true,
    note: 'Official Microsoft 14B model; strong reasoning and clean prose',
    repo: 'microsoft/phi-4-gguf', rev: '6edc2ef6664b739a8e11e62f2672ff6afe0c15ac',
    files: [{ name: 'phi-4-Q4_0.gguf', bytes: 8383418560, sha256: '367a3576b66530fac1cee6c3f47b52e7bbfb003de6cc18e2e2c9a2cc2ad89fe6' }],
  },
  {
    id: 'gpt-oss-20b', label: 'GPT-OSS 20B', by: 'OpenAI', license: 'Apache-2.0', mb: 12110, billions: 20.9, active: 3.6, context: 131072, memGB: 24, gpu: true, pick: true, reasoningEffort: true,
    note: 'OpenAI open-weight MoE: 21B capability at fast 3.6B active speed',
    repo: 'ggml-org/gpt-oss-20b-GGUF', rev: '41e8a94d15d62070b36cf4553a0250717ecf46b8',
    files: [{ name: 'gpt-oss-20b-MXFP4.gguf', bytes: 12109566624, sha256: '27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901' }],
  },

  // ---------- 32 GB GPU tier ----------
  {
    id: 'gemma-4-26b-a4b', label: 'Gemma 4 26B-A4B', by: 'Google', license: 'Apache-2.0', mb: 14618, billions: 25.2, active: 3.8, context: 262144, memGB: 32, gpu: true, pick: true,
    note: 'Faithful MoE summariser with 256K context and fast 3.8B active speed',
    repo: 'ggml-org/gemma-4-26B-A4B-it-GGUF', rev: '9cf8c8db0f83fb4582f15381f8fb1a7c1b0b9ca2',
    files: [{ name: 'gemma-4-26B-A4B-it-Q4_0.gguf', bytes: 14618145824, sha256: 'd208665ab1cd3a69f7a9a4bc59430e8448c8093d9b06334f566ac59d6d504a03' }],
  },
  {
    id: 'gemma-4-31b', label: 'Gemma 4 31B', by: 'Google', license: 'Apache-2.0', mb: 17992, billions: 30.7, active: 30.7, context: 262144, memGB: 32, gpu: true,
    note: 'Dense 31B Gemma 4 for top-tier local writing and reasoning',
    repo: 'ggml-org/gemma-4-31B-it-GGUF', rev: 'f39d380138390ea246513ff0f087352f3cfc3a1b',
    files: [{ name: 'gemma-4-31B-it-Q4_0.gguf', bytes: 17992313088, sha256: '031dc1c5fa9c5a0abbf3c39c5173fb2af65f5ac2dc2a090268561d3c72dcd834' }],
  },
  {
    id: 'nemotron-3.5-lightning-30b', label: 'Nemotron 3.5 Lightning 30B', by: 'NVIDIA', license: 'OpenMDW-1.1', mb: 18898, billions: 31.6, active: 3.5, context: 262144, memGB: 32, gpu: true,
    note: 'NVIDIA hybrid MoE: very fast 3.5B active speed with 256K context',
    repo: 'ggml-org/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-GGUF', rev: '75d8aba6a80eb9481ae3802f39ed8abb06d6e2e0',
    files: [{ name: 'NVIDIA-Nemotron-3.5-Lightning-30B-A3B-Q4_0.gguf', bytes: 18898091616, sha256: 'b09a3de2c7459c63590e23f4ddc52670d12dc7c28fd834e71cb6c917423b133b' }],
  },
  {
    id: 'muse-glimmer-30b', label: 'Muse Glimmer 30B', by: 'Meta', license: 'Apache-2.0', mb: 19246, billions: 27.9, active: 27.9, context: 131072, memGB: 32, gpu: true,
    note: 'Meta Superintelligence Lab open-weight model (Apache-2.0)',
    repo: 'ggml-org/Muse-Glimmer-30B-GGUF', rev: '96ecc700c116fd2f173427a0518b0ad053666da0',
    files: [{ name: 'Muse-Glimmer-30B-Q4_K_M.gguf', bytes: 19246215104, sha256: '4d00a51abc32243c6a59253f727d9f6599936367e219f1c9dd5297d63a51b1b0' }],
  },

  // ---------- 64 GB+ workstation tiers ----------
  {
    id: 'llama-3.3-70b', label: 'Llama 3.3 70B', by: 'Meta', license: 'Llama 3.3', mb: 42520, billions: 70.6, active: 70.6, context: 131072, memGB: 64, gpu: true, pick: true,
    note: 'Flagship open Meta Llama 70B for 64 GB workstations',
    repo: 'bartowski/Llama-3.3-70B-Instruct-GGUF', rev: 'b6c5c9f176f3279204034e1d16d393105e95cb88',
    files: [{ name: 'Llama-3.3-70B-Instruct-Q4_K_M.gguf', bytes: 42520398816, sha256: '32df3baccb556f9840059b2528b2dee4d3d516b24afdfb9d0c56ff5f63e3a664' }],
  },
  {
    id: 'gpt-oss-120b', label: 'GPT-OSS 120B', by: 'OpenAI', license: 'Apache-2.0', mb: 63387, billions: 116.8, active: 5.1, context: 131072, memGB: 96, gpu: true, pick: true, reasoningEffort: true,
    note: 'OpenAI flagship 120B open-weight MoE: strong reasoning at 5.1B speed',
    repo: 'ggml-org/gpt-oss-120b-GGUF', rev: 'f59990363fbbb67f01bce03e5e7bf0929e3e320b',
    files: [{ name: 'gpt-oss-120b-MXFP4.gguf', bytes: 63387346208, sha256: '582bd40f6886200101f4c4ed9f25f3fe80cc14c86e9e2b37746cd8904a0c622d' }],
  },
]
// The one that runs anywhere it's offered: what's offered at all depends on it.
export const DEFAULT = 'gemma-4-e2b'
// How a model is named among the others (chatmodels.js): "bridge:<id>".
export const idOf = (mid) => `bridge:${mid}`
export const isOurs = (id) => /^bridge:/.test(String(id || ''))

// ---------- Custom GGUF models downloaded from Hugging Face ----------
const DIR = () => path.join(DATA, 'models', 'llm')
const CUSTOM_FILE = () => path.join(DIR(), 'custom.json')
const HF_REPO_RE = /^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,120}$/
const HF_REV_RE = /^([0-9a-f]{7,64}|main)$/i
const SAFE_ID_RE = /^[a-z0-9][a-z0-9._-]{1,90}$/
const SAFE_SHA_RE = /^[0-9a-f]{64}$/i

// Estimate system RAM (GB) needed for a GGUF download of `bytes` beside the OS, Bridge AI and KV cache.
export function estimateMemGB(bytes) {
  const gb = (Number(bytes) || 0) / 1e9
  if (gb <= 3.2) return 8
  if (gb <= 7.8) return 16
  if (gb <= 13.0) return 24
  if (gb <= 21.0) return 32
  if (gb <= 32.0) return 48
  if (gb <= 46.0) return 64
  if (gb <= 70.0) return 96
  return Math.ceil(gb * 1.45 + 8)
}

function loadCustom() {
  try {
    const raw = JSON.parse(fs.readFileSync(CUSTOM_FILE(), 'utf8'))
    if (!Array.isArray(raw)) return []
    return raw.filter((m) => m && SAFE_ID_RE.test(m.id || '') && HF_REPO_RE.test(m.repo || '') && Array.isArray(m.files) && m.files.length > 0)
  } catch { return [] }
}
function saveCustom(list) {
  ensureDir(DIR())
  writeFileAtomic(CUSTOM_FILE(), `${JSON.stringify(list, null, 2)}\n`)
}
export function allModels() {
  const seen = new Set(MODELS.map((m) => m.id))
  return [...MODELS, ...loadCustom().filter((m) => !seen.has(m.id))]
}
const model = (id = DEFAULT) => allModels().find((m) => m.id === String(id || '').replace(/^bridge:/, '')) || null
export const findModel = (id) => model(id)
// Its name, for a model id ("bridge:gemma-4-e4b" -> "Gemma 4 E4B").
export const labelOf = (id) => model(id)?.label || null

// Your settings (index.js): the model you picked in Settings › Model Providers (llmModel), if any.
let conf = {}
export const configure = (c) => { conf = c || {} }
const picked = () => (allModels().some((m) => m.id === conf.llmModel) ? conf.llmModel : null)

const HF = () => (process.env.BRIDGE_MODELS_URL || 'https://huggingface.co').replace(/\/+$/, '')
const standIns = (() => { try { return JSON.parse(fs.readFileSync(process.env.BRIDGE_LLM_MODELS, 'utf8')) } catch { return {} } })()
const filesOf = (m) => standIns[m.id]?.files || m.files
const dirOf = (m) => path.join(DIR(), m.id)
const urlOf = (m, f) => {
  const remotePath = String(f.path || f.name).split('/').map(encodeURIComponent).join('/')
  if (process.env.BRIDGE_MODELS_URL && !m.custom) return `${HF()}/${m.id}/${f.name}`
  return `${HF()}/${m.repo}/resolve/${encodeURIComponent(m.rev || 'main')}/${remotePath}`
}
const size = (f) => { try { return fs.statSync(f).size } catch { return -1 } }
// Downloaded: every file there at its full size (each was checked against its SHA-256 before it got its name).
export const have = (id = DEFAULT) => { const m = model(id); return !!m && filesOf(m).every((f) => size(path.join(dirOf(m), f.name)) === f.bytes) }

// ---------- What this computer can run ----------
// The builds scripts/llama.js fetches, by platform and chip, and what each needs (its build.json says
// so too, and wins): the Mac's from macOS 13.3; Linux's from glibc 2.34 (x64) or 2.38 on Linux Arm;
// the x64 app on Windows on Arm tries the Arm build first, then its own (emulated).
export const NEEDS = { 'darwin-arm64': { macos: '13.3' }, 'darwin-x64': { macos: '13.3' }, 'win32-x64': {}, 'win32-arm64': {}, 'linux-x64': { glibc: '2.34' }, 'linux-arm64': { glibc: '2.38' } }
const keysFor = (m) => (m.platform === 'win32' && m.emulated ? ['win32-arm64', 'win32-x64'] : [`${m.platform}-${m.arch}`])
const exe = (key) => (key.startsWith('win32') ? 'llama-server.exe' : 'llama-server')
// The builds that came with this copy of Bridge AI, for this computer: [{ key, bin, needs }].
function builds(m) {
  // One given in its place is held to what this computer's own build would need.
  if (process.env.BRIDGE_LLAMA_SERVER) return [{ key: 'given', bin: process.env.BRIDGE_LLAMA_SERVER, needs: NEEDS[keysFor(m)[0]] || {} }]
  return keysFor(m).map((key) => {
    const dir = path.join(ROOT, 'native', 'llama', key)
    let meta = {}
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'build.json'), 'utf8')) } catch { /* none */ }
    return { key, bin: path.join(dir, exe(key)), needs: { ...NEEDS[key], ...(meta.macos ? { macos: meta.macos } : {}), ...(meta.glibc ? { glibc: meta.glibc } : {}) }, gpu: meta.gpu || null }
  }).filter((b) => fs.existsSync(b.bin))
}
// Whether a build can run on this computer (m: machine()), as { ok, why }. Pure, so tests can ask it
// about any computer. build: what came with the app ({ key, needs }), or null; probe: whether it
// loaded here ({ ok, error }), once it's been tried.
export function fitRuntime(m, { build = null, probe = null } = {}) {
  if (!NEEDS[`${m.platform}-${m.arch}`] && !(m.platform === 'win32' && m.emulated)) return { ok: false, why: `There's no llama.cpp build for ${m.platform} on ${m.arch}` }
  if (!build) return { ok: false, why: m.docker ? 'llama.cpp isn\'t in the Docker image' : 'llama.cpp didn\'t come with this copy of Bridge AI (the desktop app has it)' }
  const need = build.needs || {}
  if (need.macos && m.platform === 'darwin' && m.os && !atLeast(m.os, need.macos)) return { ok: false, why: `llama.cpp needs macOS ${need.macos} or later; this Mac has ${m.os}` }
  if (need.glibc && m.platform === 'linux' && !m.glibc) return { ok: false, why: 'llama.cpp needs a Linux with glibc (this one uses another C library)' }
  if (need.glibc && m.platform === 'linux' && !atLeast(m.glibc, need.glibc)) return { ok: false, why: `llama.cpp needs glibc ${need.glibc} or later; this Linux has ${m.glibc}` }
  if (probe && !probe.ok) return { ok: false, why: `llama.cpp doesn't load on this computer: ${probe.error}` }
  return { ok: true, why: null }
}
// A GPU llama.cpp can use here: Apple Silicon's (Metal), or one its device list names (Vulkan on
// Windows and Linux). Not an Intel Mac's: Metal there gives wrong answers, so it runs on the
// processor (start()). gpu: the GPU's name from the device list, once it's been asked.
export const gpuPath = (m, gpu) => !(m.platform === 'darwin' && m.arch === 'x64') && !!gpu
// What a model needs of the computer itself, build aside: { ok, why }. o.gpu: the GPU found, or none.
export function fitNeeds(mod, m, o = {}) {
  if (mod.memGB && m.memGB && m.memGB < mod.memGB) return { ok: false, why: `${mod.label} needs ${mod.memGB} GB of memory; this computer has ${m.memGB} GB` }
  if (mod.gpu && !gpuPath(m, o.gpu)) return { ok: false, why: `${mod.label} needs a GPU llama.cpp can use, and this computer would run it on its processor alone, where a meeting's notes would take many minutes` }
  return { ok: true, why: null }
}
export function fitModel(mod, m, o = {}) {
  const need = fitNeeds(mod, m, o)
  return need.ok ? fitRuntime(m, o) : need
}
// Memory as people know it: 17.2 GB as the OS counts it is a "16 GB" computer, and so is one that
// gives a little of it to its graphics; 14 is 14.
const SIZES = [2, 4, 6, 8, 12, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192, 256, 512]
export const sizeGB = (memGB) => { const g = (memGB || 0) / 1.073741824; return SIZES.find((x) => Math.abs(g - x) / x <= 0.07) || Math.max(1, Math.round(g)) }
// The model recommended for this computer (m: machine(); gpu: the GPU found), and why: the highest
// tier champion (pick: true) whose memory and GPU it has (falling back to the largest fitting
// curated model). { id, label, memGB, gpu, held, why: "16 GB of memory: Gemma 4 E4B" }, or null
// where none runs. Pure, so tests can ask it about any computer.
export function recommend(m, { gpu = null } = {}) {
  const fits = MODELS.filter((x) => fitNeeds(x, m, { gpu }).ok)
  if (!fits.length) return null
  const picks = fits.filter((x) => x.pick)
  const best = (picks.length ? picks : fits).at(-1)
  const onGpu = gpuPath(m, gpu)
  // Held back to a smaller one by the GPU, not the memory: said so.
  const held = !onGpu && MODELS.some((x) => x.gpu && (!x.memGB || !m.memGB || m.memGB >= x.memGB))
  const gb = sizeGB(m.memGB)
  return { id: best.id, label: best.label, memGB: gb, gpu: onGpu, held, why: `${gb} GB of memory${held ? ', processor only' : ''}: ${best.label}` }
}

// Whether a build loads, and the processors and GPUs it can use, asked of it once (its device list;
// no model is loaded): { ok, error, devices }. A Mac build's first device list also compiles
// llama.cpp's GPU shaders, which macOS keeps after: 5 seconds on an M4, longer on a slower or
// virtual Mac. So it has two minutes, and one that took longer is asked again the next time.
const PROBE_MS = Number(process.env.BRIDGE_LLAMA_PROBE_MS) || 2 * 60_000
const probes = new Map() // bin -> Promise
function probe(bin) {
  if (!probes.has(bin)) {
    probes.set(bin, new Promise((resolve) => {
      const [cmd, args, more] = command(bin, ['--list-devices'])
      execFile(cmd, args, { cwd: path.dirname(bin), env: { ...envFor(bin), ...more }, timeout: PROBE_MS, windowsHide: true }, (err, out = '', errOut = '') => {
        if (err?.killed) { probes.delete(bin); return resolve({ ok: false, error: `it took more than ${Math.round(PROBE_MS / 1000)} seconds to start`, devices: [] }) }
        const text = `${out}\n${errOut}`
        const devices = [...text.matchAll(/^\s+([A-Za-z]+\d+): (.+?) \((\d+) MiB/gm)].map((x) => ({ id: x[1], name: x[2], mb: Number(x[3]) }))
        if (err) resolve({ ok: false, error: (text.trim().split('\n').filter(Boolean).pop() || err.message).slice(0, 200), devices: [] })
        else resolve({ ok: true, error: null, devices })
      })
    }))
  }
  return probes.get(bin)
}
// Linux finds the libraries beside it this way too, whatever its build says.
const envFor = (bin) => ({ ...process.env, ...(process.platform === 'linux' ? { LD_LIBRARY_PATH: [path.dirname(bin), process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') } : {}) })
// What runs it: the program itself, or for a stand-in written in JavaScript (tests), this Node.
const command = (bin, args) => (/\.[cm]?js$/.test(bin) ? [NODE.bin, [bin, ...args], NODE.env] : [bin, args, {}])

let fitted = null // { at, ok, why, runtime: { ok, why }, bin, gpu, machine, models, recommended }
// What's offered here: the first build that came with the app and loads, on a computer with the
// memory for the smallest model, worked out again at most every 10 seconds; for each model, whether
// it runs here and why not (models), and the one recommended. The build is tried (its device list)
// only when this is asked: when Settings › Model Providers looks, or once a model is here. Never at
// start. runtime: whether llama.cpp itself runs here, memory aside (the smoke test asks).
export async function fit() {
  if (fitted && Date.now() - fitted.at < 10_000) return fitted
  const m = await machine()
  const found = builds(m)
  let rt = fitRuntime(m, { build: found[0] || null })
  let use = null
  for (const b of found) {
    const base = fitRuntime(m, { build: b })
    if (!base.ok) { rt = base; continue }
    const p = await probe(b.bin)
    rt = fitRuntime(m, { build: b, probe: p })
    if (rt.ok) { use = { ...b, devices: p.devices }; break }
  }
  const gpu = use ? use.devices.find((d) => !/^(BLAS|CPU)/i.test(d.id))?.name || null : null
  const each = Object.fromEntries(allModels().map((x) => [x.id, rt.ok ? fitModel(x, m, { build: use, gpu }) : rt]))
  const r = each[DEFAULT]
  fitted = { at: Date.now(), ok: r.ok, why: r.why, runtime: { ok: rt.ok, why: rt.why }, bin: use?.bin || null, gpu, machine: m, models: each, recommended: rt.ok ? recommend(m, { gpu }) : null }
  return fitted
}
// Whether the local model fits this computer, from what's known without starting anything: a build
// for it came with this copy of Bridge AI, and the computer has the memory the smallest model needs
// (fit() goes on to try the build, once something asks it). Tidy What I Say is on to start with where
// it does (index.js FEATURES).
export async function fits() {
  if (fitted) return fitted.ok
  const m = await machine()
  return fitModel(model(DEFAULT), m, { build: builds(m)[0] || null }).ok
}
// Whether that model runs here: { ok, why }. Evaluates freshly for custom models added after fit() cached.
function runsHere(f, mid) {
  if (f.models?.[mid]) return f.models[mid]
  const m = model(mid)
  if (!m) return { ok: false, why: 'No such model' }
  return f.runtime?.ok ? fitNeeds(m, f.machine, { gpu: f.gpu }) : f.runtime
}
// The model Settings › Model Providers acts on: the one you picked when it runs here, else the one
// recommended for this computer.
async function chosen() {
  const f = await fit()
  const p = picked()
  return model(p && runsHere(f, p).ok ? p : f.recommended?.id || DEFAULT)
}
// The one Bridge AI's jobs run on, or null: the chosen one once it's downloaded, else the largest
// that's downloaded and runs here (a smaller one downloaded before keeps working until the one for
// this computer is). Nothing is downloaded for this.
async function inUse() {
  const f = await fit()
  const c = await chosen()
  if (c && have(c.id) && runsHere(f, c.id).ok) return c
  return [...allModels()].reverse().find((x) => have(x.id) && runsHere(f, x.id).ok) || null
}
// "bridge:<id>" of the model in use, or null when none is downloaded that runs here.
export async function current() { const m = await inUse(); return m ? idOf(m.id) : null }
// Every model downloaded that runs here, the one in use first: what the model lists offer.
export async function usable() {
  const f = await fit()
  const u = await inUse()
  return allModels().filter((x) => have(x.id) && runsHere(f, x.id).ok).sort((a, b) => (b.id === u?.id) - (a.id === u?.id))
}
// Downloaded, and it can run here: offered in the model lists.
export async function ready() { return !!(await inUse()) }

// ---------- Hugging Face GGUF search & lookup (only when you ask) ----------
const HF_AUX_FILE = /(^|\/)(mmproj|imatrix|mtp-|dflash-|dspark-|eagle3-|lilicorr-|draft-)/i
const QUANT_ORDER = ['MXFP4', 'Q4_K_M', 'Q4_0', 'IQ4_XS', 'IQ4_NL', 'Q4_K_S', 'Q5_K_M', 'Q5_K_S', 'Q6_K', 'Q8_0', 'Q3_K_M', 'IQ3_M', 'Q2_K']
const quantOf = (name) => {
  const m = /(MXFP4|NVFP4|Q[2-8]_[0K](?:_[SMLX]{1,2})?|IQ[1-4]_[A-Z]{1,3}|BF16|F16)/i.exec(name)
  return m ? m[1].toUpperCase() : null
}
const cleanLicense = (meta) => {
  const tag = (meta?.tags || []).find((t) => t.startsWith('license:'))
  const raw = meta?.cardData?.license_name || (tag ? tag.slice(8) : '') || (typeof meta?.cardData?.license === 'string' ? meta.cardData.license : '')
  if (!raw || raw === 'other') return 'Open weights'
  if (/^apache-2\.0$/i.test(raw)) return 'Apache-2.0'
  if (/^mit$/i.test(raw)) return 'MIT'
  return raw.slice(0, 32)
}
// Search Hugging Face for GGUF repositories. Only called when the user submits a search.
export async function searchHf(query) {
  const q = String(query || '').trim()
  if (!q) return { results: [] }
  if (q.length > 160) throw new Error('Search query is too long')
  const url = `${HF()}/api/models?search=${encodeURIComponent(q)}&filter=gguf&sort=downloads&direction=-1&limit=15`
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!r.ok) throw new Error(`Hugging Face returned HTTP ${r.status}`)
  const data = await r.json()
  if (!Array.isArray(data)) return { results: [] }
  return {
    results: data
      .filter((m) => m?.id && HF_REPO_RE.test(m.id))
      .map((m) => ({
        repo: m.id,
        author: m.id.split('/')[0],
        name: m.id.split('/')[1],
        downloads: Number(m.downloads) || 0,
        likes: Number(m.likes) || 0,
        license: cleanLicense(m),
        gated: !!m.gated,
      })),
  }
}

// Inspect a Hugging Face repo's GGUF files (grouping split shards) and evaluate hardware fit for
// this computer. Only called when the user picks or enters a repo.
export async function listHfFiles(rawRepo) {
  const repo = String(rawRepo || '').trim().replace(/^https?:\/\/huggingface\.co\//i, '').replace(/\/+$/, '')
  if (!HF_REPO_RE.test(repo)) throw new Error('Enter a Hugging Face repository as owner/model-name')
  const f = await fit()
  const metaRes = await fetch(`${HF()}/api/models/${repo}`, { signal: AbortSignal.timeout(15_000) })
  if (metaRes.status === 404) throw new Error(`Repository "${repo}" was not found on Hugging Face`)
  if (!metaRes.ok) throw new Error(`Hugging Face returned HTTP ${metaRes.status}`)
  const meta = await metaRes.json()
  const rev = typeof meta.sha === 'string' && HF_REV_RE.test(meta.sha) ? meta.sha : 'main'
  const treeRes = await fetch(`${HF()}/api/models/${repo}/tree/${encodeURIComponent(rev)}?recursive=true`, { signal: AbortSignal.timeout(15_000) })
  if (!treeRes.ok) throw new Error(`Couldn't read files in ${repo} (HTTP ${treeRes.status})`)
  const tree = await treeRes.json()
  const rawFiles = (Array.isArray(tree) ? tree : [])
    .filter((x) => x?.type === 'file' && typeof x.path === 'string' && /\.gguf$/i.test(x.path) && !HF_AUX_FILE.test(x.path) && Number(x.size) > 0)

  // Group split GGUF shards (e.g. foo-00001-of-00002.gguf + foo-00002-of-00002.gguf) into one entry.
  const groups = new Map()
  for (const x of rawFiles) {
    const base = path.basename(x.path)
    const shard = /^(.+)-(\d{5})-of-(\d{5})\.gguf$/i.exec(base)
    const key = shard ? `${path.dirname(x.path)}/${shard[1]}` : x.path
    const item = { name: base, path: x.path, bytes: Number(x.size), sha256: SAFE_SHA_RE.test(x.lfs?.oid || '') ? x.lfs.oid.toLowerCase() : null, part: shard ? Number(shard[2]) : 1, of: shard ? Number(shard[3]) : 1 }
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }

  const context = Number(meta.gguf?.context_length) || 32768
  const author = repo.split('/')[0]
  const repoShort = repo.split('/')[1].replace(/-GGUF$/i, '')
  const license = cleanLicense(meta)
  const existing = new Set(allModels().filter((m) => have(m.id)).map((m) => `${m.repo}:${m.files?.[0]?.name}`))

  const entries = []
  for (const parts of groups.values()) {
    parts.sort((a, b) => a.part - b.part)
    // Skip incomplete shard sets.
    if (parts[0].of > 1 && parts.length !== parts[0].of) continue
    const bytes = parts.reduce((n, p) => n + p.bytes, 0)
    const mb = Math.round(bytes / 1e6)
    const first = parts[0].name
    const quant = quantOf(first) || quantOf(parts[0].path) || ''
    const memGB = estimateMemGB(bytes)
    const gpu = bytes >= 3.5e9
    const label = quant ? `${repoShort} (${quant})` : repoShort
    const check = f.runtime.ok ? fitNeeds({ label, memGB, gpu }, f.machine, { gpu: f.gpu }) : f.runtime
    entries.push({
      id: customId(repo, first),
      label,
      quant: quant || 'GGUF',
      file: first,
      parts: parts.length,
      bytes,
      mb,
      memGB,
      gpu,
      fits: check.ok,
      why: check.why,
      have: existing.has(`${repo}:${first}`),
      files: parts.map(({ name, path: p, bytes: b, sha256 }) => ({ name, ...(p !== name ? { path: p } : {}), bytes: b, ...(sha256 ? { sha256 } : {}) })),
    })
  }
  const qRank = (q) => { const i = QUANT_ORDER.indexOf(q); return i >= 0 ? i : 99 }
  entries.sort((a, b) => Number(b.fits) - Number(a.fits) || qRank(a.quant) - qRank(b.quant) || a.bytes - b.bytes)
  const bestFit = entries.find((e) => e.fits)
  if (bestFit) bestFit.recommended = true
  return { repo, rev, author, name: repoShort, license, gated: !!meta.gated, context, files: entries }
}

function customId(repo, fileName) {
  const base = `${repo}-${String(fileName).replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/i, '')}`
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  const hash = crypto.createHash('sha256').update(`${repo}/${fileName}`).digest('hex').slice(0, 6)
  return `hf-${base.slice(0, 68)}-${hash}`
}

// Register a custom Hugging Face GGUF model (validated strictly) so it can be downloaded, listed,
// used, and removed identically to curated models.
export async function registerHfModel(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('Missing Hugging Face model details')
  const repo = String(spec.repo || '').trim()
  if (!HF_REPO_RE.test(repo)) throw new Error('Invalid Hugging Face repository')
  const rev = String(spec.rev || 'main').trim()
  if (!HF_REV_RE.test(rev)) throw new Error('Invalid Hugging Face revision')
  if (!Array.isArray(spec.files) || !spec.files.length || spec.files.length > 32) throw new Error('Invalid model file list')
  const files = []
  const names = new Set()
  for (const x of spec.files) {
    const rawPath = String(x?.path || x?.name || '').trim()
    if (!rawPath || rawPath.startsWith('/') || rawPath.includes('..') || !/\.gguf$/i.test(rawPath)) throw new Error(`Invalid GGUF file path: ${rawPath}`)
    const name = path.basename(rawPath)
    if (!name || names.has(name)) throw new Error(`Duplicate GGUF file name: ${name}`)
    names.add(name)
    const bytes = Number(x?.bytes)
    if (!Number.isFinite(bytes) || bytes <= 0) throw new Error(`Invalid size for ${name}`)
    const sha256 = x?.sha256 && SAFE_SHA_RE.test(String(x.sha256)) ? String(x.sha256).toLowerCase() : null
    files.push({ name, ...(rawPath !== name ? { path: rawPath } : {}), bytes, ...(sha256 ? { sha256 } : {}) })
  }
  const bytes = files.reduce((n, x) => n + x.bytes, 0)
  const id = customId(repo, files[0].name)
  const existing = allModels().find((m) => m.id === id)
  if (existing) return existing
  const repoShort = repo.split('/')[1].replace(/-GGUF$/i, '')
  const quant = quantOf(files[0].name)
  const entry = {
    id,
    label: String(spec.label || (quant ? `${repoShort} (${quant})` : repoShort)).trim().slice(0, 80),
    by: String(spec.by || repo.split('/')[0]).trim().slice(0, 48),
    license: String(spec.license || 'Open weights').trim().slice(0, 32),
    mb: Math.max(1, Math.round(bytes / 1e6)),
    billions: Math.max(1, Math.round((bytes / 0.6e9) * 10) / 10),
    active: Math.max(1, Math.round((bytes / 0.6e9) * 10) / 10),
    context: Math.min(262144, Math.max(4096, Number(spec.context) || 32768)),
    memGB: estimateMemGB(bytes),
    gpu: bytes >= 3.5e9,
    note: `Downloaded from Hugging Face (${repo})`,
    custom: true,
    repo,
    rev,
    files,
  }
  const f = await fit()
  const here = f.runtime.ok ? fitNeeds(entry, f.machine, { gpu: f.gpu }) : f.runtime
  if (!here.ok) throw new Error(here.why || 'This model can\'t run on this computer')
  const list = loadCustom().filter((x) => x.id !== id)
  list.push(entry)
  saveCustom(list)
  changed()
  return entry
}

// ---------- The download ----------
const downloads = new Map() // id -> { got, total, error, stop, done }
const hashOf = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256')
  fs.createReadStream(file).on('data', (b) => h.update(b)).on('end', () => resolve(h)).on('error', reject)
})
// One file: picked up where an earlier try stopped (its .part, asked for the rest), checked against
// its SHA-256 as a whole when pinned/LFS-hashed, and thrown away when it doesn't match.
async function fetchFile(m, f, d) {
  const dest = path.join(dirOf(m), f.name)
  if (size(dest) === f.bytes) { d.got += f.bytes; return }
  const tmp = `${dest}.part`
  let at = Math.max(0, size(tmp))
  if (at > f.bytes) { fs.rmSync(tmp, { force: true }); at = 0 }
  let h = f.sha256 ? (at ? await hashOf(tmp) : crypto.createHash('sha256')) : null
  d.got += at
  if (at < f.bytes) {
    const res = await fetch(urlOf(m, f), { headers: at ? { Range: `bytes=${at}-` } : {}, signal: AbortSignal.any([d.stop.signal, AbortSignal.timeout(4 * 60 * 60 * 1000)]) })
    if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`)
    if (at && res.status !== 206) { d.got -= at; at = 0; h = f.sha256 ? crypto.createHash('sha256') : null }
    const out = fs.createWriteStream(tmp, { flags: at ? 'a' : 'w' })
    try {
      for await (const chunk of res.body) {
        d.got += chunk.length
        h?.update(chunk)
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r))
      }
    } finally { await new Promise((resolve) => out.end(resolve)) }
    if (size(tmp) !== f.bytes) throw new Error('The download was cut short; try again')
  }
  if (f.sha256 && h.digest('hex') !== f.sha256) {
    fs.rmSync(tmp, { force: true })
    throw new Error(`The download of ${f.name} didn't match its checksum, so it was thrown away. Try again.`)
  }
  fs.renameSync(tmp, dest)
}
// Only ever from you (a Download button: Settings › Model Providers', or where Tidy what I say needs
// it, src/dictation/Tidy.jsx): nothing else in Bridge AI calls this. No id: the chosen one.
export async function fetchModel(mid) {
  const m = mid ? model(mid) : await chosen()
  if (!m) throw new Error('No such model')
  const id = m.id
  if (have(id) || (downloads.has(id) && !downloads.get(id).error)) return id
  const f = await fit()
  const here = runsHere(f, id)
  if (!here.ok) throw new Error(here.why || 'The local model can\'t run on this computer')
  const files = filesOf(m)
  const d = { got: 0, total: files.reduce((n, x) => n + x.bytes, 0), error: null, stop: new AbortController() }
  downloads.set(id, d)
  d.done = (async () => {
    let url = urlOf(m, files[0])
    try {
      fs.mkdirSync(dirOf(m), { recursive: true })
      // Room for it first: what's still to come, and a little over.
      const left = files.reduce((n, x) => (size(path.join(dirOf(m), x.name)) === x.bytes ? n : n + Math.max(0, x.bytes - Math.max(0, size(path.join(dirOf(m), `${x.name}.part`))))), 0)
      const free = await freeBytes(DIR())
      if (free != null && free < left + 200e6) throw new Error(`Not enough free space: ${m.label} needs ${Math.ceil((left + 200e6) / 1e6)} MB, and there's ${Math.floor(free / 1e6)} MB free.`)
      for (const x of files) { url = urlOf(m, x); await fetchFile(m, x, d) }
      downloads.delete(id)
      changed()
    } catch (e) {
      if (d.stop.signal.aborted) { if (downloads.get(id) === d) downloads.delete(id) } else d.error = downloadError(e, url)
    }
  })()
  return id
}
// A download going (or stopped by a problem): { percent, error }, or null.
export const downloading = (id = DEFAULT) => { const d = downloads.get(model(id)?.id); return d ? { percent: d.total ? Math.min(100, Math.floor((d.got / d.total) * 100)) : 0, error: d.error } : null }
export const downloaded = (id = DEFAULT) => downloads.get(model(id)?.id)?.done || Promise.resolve()
// Stops it first if it's running, and its download if one is going (Windows won't delete a file in
// use). No id: the chosen one. Custom HF models are also removed from custom.json.
export async function removeModel(mid) {
  const m = mid ? model(mid) : await chosen()
  if (!m) throw new Error('No such model')
  const d = downloads.get(m.id)
  if (d) { d.stop.abort(); await d.done }
  downloads.delete(m.id)
  if (server?.model === m.id) await stop()
  fs.rmSync(dirOf(m), { recursive: true, force: true })
  if (m.custom) {
    const next = loadCustom().filter((x) => x.id !== m.id)
    saveCustom(next)
  }
  changed()
  return m.id
}
// The model lists (chatmodels.js) are told when it comes or goes.
let stamp = 0
export const listStamp = () => stamp
const changed = () => { stamp++ }

// ---------- llama-server, while it's used ----------
// How long it stays loaded after its last answer (letgo.js; BRIDGE_LLM_IDLE_MS, tests), or null to
// keep it loaded.
const idleMs = () => letGo.ms(process.env.BRIDGE_LLM_IDLE_MS)
let server = null // { proc, model, port, key, ctx, ready, busy, idle, err }
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer()
  s.once('error', reject)
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) })
})
// How much it reads at a time: 16K tokens, or 32K with 16 GB of memory or more, capped by the
// model's own max context (e.g. Phi-4's 16K or a smaller custom GGUF).
export const contextFor = (memGB, mod = null) => Math.min(mod?.context || 32768, memGB >= 16 ? 32768 : 16384)
export async function stop() {
  const s = server
  server = null
  if (!s) return
  clearTimeout(s.idle)
  s.stopped = true
  try { s.proc.kill() } catch { /* gone */ }
  await new Promise((r) => (s.proc.exitCode !== null || s.proc.signalCode ? r() : s.proc.once('exit', r)))
}
process.on('exit', () => { try { server?.proc.kill() } catch { /* gone */ } })

async function start(m) {
  const f = await fit()
  if (!f.ok || !f.bin) throw Object.assign(new Error(f.why || 'The local model can\'t run on this computer'), { code: 'not_here' })
  const here = runsHere(f, m.id)
  if (!here.ok) throw Object.assign(new Error(here.why), { code: 'not_here' })
  if (!have(m.id)) throw Object.assign(new Error(`${m.label} isn't downloaded. Download it in ${placeEn('providers')}.`), { code: 'not_downloaded' })
  const port = await freePort()
  const key = crypto.randomBytes(24).toString('hex')
  const ctx = contextFor(f.machine.memGB, m)
  const args = ['-m', path.join(dirOf(m), filesOf(m)[0].name), '--host', '127.0.0.1', '--port', String(port), '-c', String(ctx), '-np', '1', '--alias', 'bridge', '--no-webui']
  // Metal on an Intel Mac's GPU gives wrong answers (llama.cpp #30702): the processor there.
  if (f.machine.platform === 'darwin' && f.machine.arch === 'x64') args.push('-ngl', '0')
  const [cmd, argv, more] = command(f.bin, args)
  const proc = spawn(cmd, argv, { cwd: path.dirname(f.bin), env: { ...envFor(f.bin), ...more, LLAMA_API_KEY: key }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
  const me = { proc, model: m.id, port, key, ctx, busy: 0, err: '', started: Date.now() }
  proc.stderr.on('data', (b) => { me.err = (me.err + b).slice(-3000) })
  proc.on('error', (e) => { me.err += `\n${e.message}` })
  proc.on('exit', () => { clearTimeout(me.idle); if (server === me) server = null })
  me.ready = (async () => {
    const end = Date.now() + 3 * 60_000 // a big model from a slow disk
    while (Date.now() < end) {
      if (proc.exitCode !== null || proc.signalCode) throw Object.assign(new Error(`${m.label} stopped as it loaded: ${me.err.trim().split('\n').filter(Boolean).pop() || proc.exitCode || proc.signalCode}`), { code: 'stopped' })
      try { if ((await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) })).ok) return } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 250))
    }
    throw Object.assign(new Error(`${m.label} took too long to load`), { code: 'stopped' })
  })()
  server = me
  try { await me.ready } catch (e) { if (server === me) await stop(); throw e }
  return me
}
const live = (s) => s && !s.stopped && s.proc.exitCode === null && !s.proc.signalCode
// Unused for a while from now: the model's memory goes back. (Asked to let go while it worked:
// now.)
function idleLater(s) {
  clearTimeout(s.idle)
  if (letGo.doneNow('llm')) { stop().then(() => letGo.idle('llm', 'after')); return }
  const wait = idleMs()
  if (wait == null) return
  s.idle = setTimeout(() => { if (server === s && !s.busy) stop().then(() => letGo.idle('llm')) }, wait)
  s.idle.unref?.()
}
let starting = null // { model, p }
// llama-server with model m, started if need be. Another model loaded finishes what it's doing and
// makes way first: two at once could take more memory than the computer has.
async function running(m) {
  for (;;) {
    if (starting) {
      if (starting.model === m.id) return starting.p
      await starting.p.catch(() => {})
      continue
    }
    if (live(server) && server.model === m.id) { await server.ready; return server }
    if (live(server)) {
      while (live(server) && server.busy) await new Promise((r) => setTimeout(r, 200))
      await stop()
      continue
    }
    const me = { model: m.id }
    me.p = start(m).finally(() => { if (starting === me) starting = null; letGo.changed() })
    starting = me
    letGo.changed()
    return me.p
  }
}
// The model asked for by its id ("bridge:gemma-4-e4b" or "gemma-4-e4b"), else the one in use.
async function wanted(id) {
  const m = id ? model(id) : await inUse()
  if (m) return m
  if (id) throw Object.assign(new Error(`There's no local model called ${String(id).replace(/^bridge:/, '')}`), { code: 'not_here' })
  const c = await chosen()
  throw Object.assign(new Error(`${c?.label || 'The local model'} isn't downloaded. Download it in ${placeEn('providers')}.`), { code: 'not_downloaded' })
}
// Runs fn({ url, key, ctx, model }) against llama-server running that model (id; none: the one in
// use), starting it first if need be. One that stops in the middle (a crash, or the computer short
// of memory) is started again and asked again, once; a second stop is said as it is.
const dropped = (e) => /fetch failed|ECONNRESET|ECONNREFUSED|socket hang up|other side closed|terminated|UND_ERR_SOCKET/i.test(`${e?.message} ${e?.cause?.code || ''} ${e?.cause?.message || ''}`)
export async function use(fn, id) {
  const m = await wanted(id)
  for (let tries = 0; ; tries++) {
    const s = await running(m)
    s.busy++
    clearTimeout(s.idle)
    try {
      return await fn({ url: `http://127.0.0.1:${s.port}`, key: s.key, ctx: s.ctx, model: s.model })
    } catch (e) {
      if (tries === 0 && dropped(e)) {
        await new Promise((r) => setTimeout(r, 100))
        if (!live(s)) continue
      }
      if (dropped(e) && !live(s)) throw Object.assign(new Error(`${m.label} stopped while it worked${s.err.trim() ? `: ${s.err.trim().split('\n').filter(Boolean).pop().slice(0, 200)}` : ''}`), { code: 'stopped' })
      throw e
    } finally {
      s.busy--
      if (!s.busy && live(s)) idleLater(s)
    }
  }
}
// Started ahead of a job that's on its way (dictation to tidy, while you're still talking), so the
// job doesn't wait for the model to load; let go when idle, as after any answer. Only once it's
// downloaded and can run here, and nothing if it's running or starting already.
export async function warm(id) {
  const m = id ? model(id) : await inUse()
  if (!m || (live(server) && server.model === m.id) || starting || !have(m.id) || !runsHere(await fit(), m.id).ok) return false
  running(m).then((s) => { if (!s.busy) idleLater(s) }, () => {})
  return true
}
// Loading now (started, not answering yet).
export const loading = () => !!starting
// Once the one starting is up (true), or it couldn't start (false); at once when none is starting.
export const whenUp = () => (starting ? starting.p.then(() => true, () => false) : Promise.resolve(!!live(server)))
// How much it reads at a time on this computer, whether it's running or not.
export async function context(id = null) {
  const m = id ? model(id) : (await inUse()) || (await chosen())
  return contextFor((await machine()).memGB, m)
}
export const loaded = () => !!live(server)
// For What Bridge AI Uses and Let go now (letgo.js).
letGo.register('llm', {
  label: 'The local model',
  state: () => (starting ? 'loading' : live(server) ? 'loaded' : null),
  busy: () => !!(live(server) && server.busy),
  pid: () => (live(server) ? server.proc.pid : null),
  model: () => (live(server) ? labelOf(server.model) : starting ? labelOf(starting.model) : null),
  stop: () => stop(),
  rearm: () => { if (live(server) && !server.busy) idleLater(server) },
})

// ---------- What Settings › Model Providers shows ----------
const shape = (m) => ({
  id: m.id, label: m.label, by: m.by, license: m.license, mb: m.mb, context: m.context, memGB: m.memGB,
  gpu: !!m.gpu, active: m.active, ...(m.note ? { note: m.note } : {}), ...(m.repo ? { repo: m.repo } : {}), ...(m.custom ? { custom: true } : {}),
})
// Hidden (offered: false) where none can run; why says why, for diagnostics. model: the one
// Settings acts on (the chosen one), have and downloading its; using: the one jobs run on now;
// models: each one that runs here (recommended first, then downloaded/custom, then strongest fitting
// tiers down); hidden: larger models that need more memory or a GPU, and why.
export async function status() {
  const f = await fit()
  const c = await chosen()
  const u = await inUse()
  const all = allModels()
  const recId = f.recommended?.id || null
  const runnable = all
    .filter((x) => runsHere(f, x.id).ok)
    .map((x) => ({ ...shape(x), have: have(x.id), downloading: downloading(x.id), recommended: recId === x.id, using: u?.id === x.id, chosen: c.id === x.id }))
    .sort((a, b) => {
      // Recommended option always at the very top, then active/downloaded/downloading/custom models,
      // then highest hardware tier fitting this machine down to lighter tiers.
      if (a.recommended !== b.recommended) return Number(b.recommended) - Number(a.recommended)
      const aActive = a.using || a.have || !!a.downloading || a.custom
      const bActive = b.using || b.have || !!b.downloading || b.custom
      if (aActive !== bActive) return Number(bActive) - Number(aActive)
      if (a.using !== b.using) return Number(b.using) - Number(a.using)
      return (b.memGB || 0) - (a.memGB || 0) || (a.mb || 0) - (b.mb || 0)
    })
  const hidden = all
    .filter((x) => !runsHere(f, x.id).ok)
    .map((x) => ({ ...shape(x), why: runsHere(f, x.id).why }))
  return {
    offered: f.ok, why: f.why, runtime: f.runtime, id: idOf((u || c).id),
    model: shape(c), have: have(c.id), downloading: downloading(c.id),
    using: u ? shape(u) : null, picked: picked(), recommended: f.recommended,
    models: runnable,
    hidden,
    loaded: loaded(), loadedModel: live(server) ? server.model : null, gpu: f.gpu, onGpu: gpuPath(f.machine, f.gpu), idleMinutes: idleMs() == null ? null : Math.max(1, Math.round(idleMs() / 60_000)),
    machine: { platform: f.machine.platform, arch: f.machine.arch, memGB: f.machine.memGB, glibc: f.machine.glibc, emulated: f.machine.emulated, docker: f.machine.docker },
  }
}
// Whether the local model can't run a job now, and why, as said where a job set to stay on this
// computer can't: null when one's in use.
export async function whyNot() {
  const f = await fit()
  if (!f.ok) return { code: 'not_here', why: f.why || 'The local model can\'t run on this computer' }
  if (await inUse()) return null
  const c = await chosen()
  const d = downloading(c.id)
  return d && !d.error ? { code: 'downloading', why: `${c.label} is still downloading (${d.percent}%)` } : { code: 'not_downloaded', why: `${c.label} isn't downloaded yet`, model: c.label }
}
