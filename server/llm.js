// The local models built into Bridge AI: curated US open-source models (Google Gemma 4, OpenAI
// GPT-OSS, Meta Llama & Muse Glimmer, Microsoft Phi-4, NVIDIA Nemotron, IBM Granite) plus any GGUF
// model you choose to download from Hugging Face, run by llama.cpp's llama-server (MIT), which
// comes with the desktop app for each platform and chip (scripts/llama.js fetches the pinned build
// at build time; desktop/stage.js puts it in, and the Mac app signs it). Nothing happens until you
// ask for it:
//   A model is downloaded only when you click Download in Open Models (or where Tidy what I say
//   needs it), never at setup or start: from Hugging Face, paused and carried on when you like,
//   checked against its SHA-256 before it gets its name, with room for it checked first, as speech
//   models are (speech.js). Hugging Face is asked (hfhub.js) only when you search it, look into one of
//   its models or download one: the list itself is catalogue().
//   llama-server starts the first time something asks the model: a process of its own, so loading
//   the model and writing an answer never run on the server's thread, on 127.0.0.1 with a key made
//   up for that run and handed over in its environment, not on its command line (by default it
//   answers any web page that asks). It stays loaded a while after its last answer (letgo.js: 5
//   minutes unless Settings › About & Updates › What Bridge AI Uses says otherwise), then stops and
//   gives its memory back. One that stops mid-answer is started again, once.
//   One model at a time: asked for another, the one loaded finishes and makes way.
// Offered only where it can run (fit()): a build for this platform and chip that loads here (macOS
// 13.3 or later; glibc 2.34 on Linux x64, 2.38 on Linux Arm), and for each model the memory it takes
// (modelfit.js: its file, what it reads at a time, what the computer needs for itself) and, for the
// larger ones, a GPU llama.cpp can use. One that would leave the computer without memory isn't
// started; one that leaves little says so. The one recommended is the largest pick that fits well
// and keeps up (recommend()); you can pick any other that runs, or another from Hugging Face. The Docker image and a server run from a checkout have no build,
// so they don't offer it (scripts/llama.js fetches one for a checkout). What it's used for is
// decided elsewhere (index.js, modeljobs.js): edit by voice and Tidy what I say, and with Auto,
// short jobs when it's downloaded; once it's downloaded, every model list offers it as "on this
// computer".
// BRIDGE_LLAMA_SERVER (tests, or a checkout's own build): the llama-server to run.
// BRIDGE_LLM_MODELS (tests): a JSON file of { id: { files, agents } } standing in for the real file's
// name, size and checksum, and for the agents it's marked good enough for. BRIDGE_MODELS_URL (tests): where models and HF API calls go instead of Hugging Face.
// BRIDGE_LLM_IDLE_MS (tests): how long it stays loaded after its last answer, whatever the setting.
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, execFile } from 'node:child_process'
import { DATA, ROOT, NODE, IS_WIN, ensureDir, writeFileAtomic } from './paths.js'
import { machine, freeBytes, freeMemory, atLeast } from './machine.js'
import { downloadError } from './speech.js'
import { localFetch } from './localfetch.js'
import { placeEn } from '../shared/places.js'
import * as letGo from './letgo.js'
import * as hub from './hfhub.js'
import { NOT_TALK, RUNS } from './gguf.js'
import { PACE, allOnCard, bytesOf, cardFor, fitOf, gpuKind, inWords, isSlow, largestGB, memoryFor, mostContext, needsFor, pagesOf, roomToStart, sizeGB, spareMB, speedRange, tokensPerSecond, wordsOf } from './modelfit.js'

// Curated US open-source models, for computers with 8 GB of memory to 96 and more, smallest first. Each is pinned to a verified Hugging Face commit revision, exact byte
// size, and LFS SHA-256 checksum, and runs on llama.cpp b11960+.
//   active: billions of parameters at work per token (governs speed on MoE & dense models).
//   mix: true for a mixture of experts, which uses a part of itself for each token (modelfit.js).
//   memGB: the memory a computer needs to run it well (modelfit.js memoryFor works it out from its
//   size; builtin-model.mjs holds the two together).
//   gpu: true where a GPU llama.cpp can use is needed for practical speed.
//   pick: the one recommended where it's the largest that fits well (recommend()).
//   good: what it's good at, by its makers' own page: quick (short answers), writing, summaries,
//   reasoning, coding, long (documents). Open Models words them.
//   cache: what it keeps of what it reads (gguf.js cacheBytes), from the file's own first bytes.
//   hosted: its name at Hugging Face's own service (Run on Hugging Face), where it's there.
//   agents: the coding agents it's good enough for ('claude', 'codex', 'opencode'), the one it does
//   best with first, and only those it's been tried with, started by Bridge AI on small tasks with
//   tests of their own it hadn't seen, on an M4 with 24 GB (24 December 2026). GPT-OSS 20B with Codex
//   did 3 of 3, in 3 to 4 minutes each; with Claude Code 6 of 6, in 1 to 2 and a half, two of them
//   with a mistake those tests don't look for. OpenCode did 4 of 7 on it, so it isn't marked, and
//   Gemma 4 12B, Gemma 4 E4B and Granite 4.2 8B failed the first task with both the others.
//   reasoningEffort: true for models (OpenAI GPT-OSS) whose Jinja template takes reasoning_effort.
export const MODELS = [
  // ---------- 8 GB tier (runs on CPU or GPU) ----------
  {
    id: 'gemma-4-e2b', label: 'Gemma 4 E2B', by: 'Google', license: 'Apache-2.0', out: '2026-03-02', mb: 2841, billions: 5.1, active: 2.3, context: 131072, memGB: 8, gpu: false, pick: true,
    good: ['quick', 'writing'], cache: { per: 6144, slide: 12288, window: 512 },
    repo: 'ggml-org/gemma-4-E2B-it-GGUF', rev: '6938c58e698502037401a5f19f6905f2fb2f7dee',
    files: [{ name: 'gemma-4-E2B-it-Q4_0.gguf', bytes: 2841481184, sha256: '8e30dff3ac4c8434c49a7036fa15564bdbb6044e42bf04550bf1a096ad7e6a52' }],
  },
  {
    id: 'llama-3.2-3b', label: 'Llama 3.2 3B', by: 'Meta', license: 'Llama 3.2', out: '2024-09-18', mb: 2019, billions: 3.2, active: 3.2, context: 131072, memGB: 8, gpu: false,
    good: ['quick', 'writing'], cache: { per: 114688, slide: 0, window: 0 },
    repo: 'bartowski/Llama-3.2-3B-Instruct-GGUF', rev: '5ab33fa94d1d04e903623ae72c95d1696f09f9e8',
    files: [{ name: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf', bytes: 2019377696, sha256: '6c1a2b41161032677be168d354123594c0e6e67d2b9227c84f296ad037c728ff' }],
  },
  {
    id: 'granite-4.2-3b', label: 'Granite 4.2 3B', by: 'IBM', license: 'Apache-2.0', out: '2026-08-07', mb: 2244, billions: 3.7, active: 3.7, context: 131072, memGB: 8, gpu: false,
    good: ['quick', 'summaries'], cache: { per: 81920, slide: 0, window: 0 },
    repo: 'ibm-granite/granite-4.2-3b-GGUF', rev: 'c40945d71cd90f249a56985e8155551a9188dc30',
    files: [{ name: 'granite-4.2-3b-Q4_K_M.gguf', bytes: 2244011552, sha256: 'e0406663965846ae22a403456eb826ccce5f450840491f71952f18a7cb78e7d5' }],
  },
  {
    id: 'phi-4-mini', label: 'Phi-4 Mini', by: 'Microsoft', license: 'MIT', out: '2025-02-19', mb: 2492, billions: 3.8, active: 3.8, context: 131072, memGB: 8, gpu: false,
    good: ['quick', 'reasoning'], cache: { per: 131072, slide: 0, window: 0 },
    repo: 'unsloth/Phi-4-mini-instruct-GGUF', rev: '78eb92a46fc37e6b524df991ed9aca9bc6aa7b80',
    files: [{ name: 'Phi-4-mini-instruct-Q4_K_M.gguf', bytes: 2491874272, sha256: '88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a' }],
  },

  // ---------- 16 GB GPU tier ----------
  {
    id: 'gemma-4-e4b', label: 'Gemma 4 E4B', by: 'Google', license: 'Apache-2.0', out: '2026-03-02', mb: 4591, billions: 8, active: 4.5, context: 131072, memGB: 16, gpu: true, pick: true,
    good: ['writing', 'summaries'], cache: { per: 16384, slide: 40960, window: 512 },
    repo: 'ggml-org/gemma-4-E4B-it-GGUF', rev: 'a69f018d7678a2b9f5e705f8903d6fb29b9b25dc',
    files: [{ name: 'gemma-4-E4B-it-Q4_0.gguf', bytes: 4590807392, sha256: 'a555b900214b477d8880e7832e0b8925e139b0159640036b09fe472b6f2097f2' }],
  },
  {
    id: 'llama-3.1-8b', label: 'Llama 3.1 8B', by: 'Meta', license: 'Llama 3.1', out: '2024-07-18', mb: 4921, billions: 8, active: 8, context: 131072, memGB: 16, gpu: true,
    good: ['writing', 'summaries'], cache: { per: 131072, slide: 0, window: 0 }, hosted: 'meta-llama/Llama-3.1-8B-Instruct',
    repo: 'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF', rev: 'bf5b95e96dac0462e2a09145ec66cae9a3f12067',
    files: [{ name: 'Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf', bytes: 4920739232, sha256: '7b064f5842bf9532c91456deda288a1b672397a54fa729aa665952863033557c' }],
  },
  {
    id: 'granite-4.2-8b', label: 'Granite 4.2 8B', by: 'IBM', license: 'Apache-2.0', out: '2026-08-07', mb: 5348, billions: 8.8, active: 8.8, context: 131072, memGB: 16, gpu: true,
    good: ['reasoning', 'coding'], cache: { per: 163840, slide: 0, window: 0 },
    repo: 'ibm-granite/granite-4.2-8b-GGUF', rev: '40810e10af3567962da08f06a982d795f4238bd5',
    files: [{ name: 'granite-4.2-8b-Q4_K_M.gguf', bytes: 5347917952, sha256: '16a9369d0805f80b7377d25d87f937a90c05dc04ad79173a52001e42c9aab311' }],
  },
  {
    id: 'gemma-4-12b', label: 'Gemma 4 12B', by: 'Google', license: 'Apache-2.0', out: '2026-05-23', mb: 7220, billions: 11.9, active: 11.9, context: 262144, memGB: 16, gpu: true,
    good: ['writing', 'long'], cache: { per: 16384, slide: 327680, window: 1024 },
    repo: 'ggml-org/gemma-4-12B-it-GGUF', rev: '501d13dba70e3c02b1b12c78fd9e6b08ad413960',
    files: [{ name: 'gemma-4-12B-it-Q4_0.gguf', bytes: 7219673216, sha256: '3712b9bd32cae83a22f67ee7a4466d8d7a4f21646ac8a07d19bf9418e8767a70' }],
  },

  // ---------- 24 GB GPU tier ----------
  {
    id: 'phi-4', label: 'Phi-4 14B', by: 'Microsoft', license: 'MIT', out: '2024-12-11', mb: 8383, billions: 14.7, active: 14.7, context: 16384, memGB: 24, gpu: true,
    good: ['reasoning', 'writing'], cache: { per: 204800, slide: 0, window: 0 },
    repo: 'microsoft/phi-4-gguf', rev: '6edc2ef6664b739a8e11e62f2672ff6afe0c15ac',
    files: [{ name: 'phi-4-Q4_0.gguf', bytes: 8383418560, sha256: '367a3576b66530fac1cee6c3f47b52e7bbfb003de6cc18e2e2c9a2cc2ad89fe6' }],
  },
  {
    id: 'gpt-oss-20b', label: 'GPT-OSS 20B', by: 'OpenAI', license: 'Apache-2.0', out: '2025-08-04', mb: 12110, billions: 20.9, active: 3.6, mix: true, context: 131072, memGB: 24, gpu: true, pick: true, reasoningEffort: true, agents: ['codex', 'claude'],
    good: ['reasoning', 'coding'], cache: { per: 24576, slide: 24576, window: 128 }, hosted: 'openai/gpt-oss-20b',
    repo: 'ggml-org/gpt-oss-20b-GGUF', rev: '41e8a94d15d62070b36cf4553a0250717ecf46b8',
    files: [{ name: 'gpt-oss-20b-MXFP4.gguf', bytes: 12109566624, sha256: '27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901' }],
  },

  // ---------- 32 GB GPU tier ----------
  {
    id: 'gemma-4-26b-a4b', label: 'Gemma 4 26B-A4B', by: 'Google', license: 'Apache-2.0', out: '2026-03-11', mb: 14618, billions: 25.2, active: 3.8, mix: true, context: 262144, memGB: 32, gpu: true, pick: true,
    good: ['writing', 'summaries', 'long'], cache: { per: 20480, slide: 204800, window: 1024 }, hosted: 'google/gemma-4-26B-A4B-it',
    repo: 'ggml-org/gemma-4-26B-A4B-it-GGUF', rev: '9cf8c8db0f83fb4582f15381f8fb1a7c1b0b9ca2',
    files: [{ name: 'gemma-4-26B-A4B-it-Q4_0.gguf', bytes: 14618145824, sha256: 'd208665ab1cd3a69f7a9a4bc59430e8448c8093d9b06334f566ac59d6d504a03' }],
  },
  {
    id: 'nemotron-3.5-lightning-30b', label: 'Nemotron 3.5 Lightning 30B', by: 'NVIDIA', license: 'OpenMDW-1.1', out: '2026-08-01', mb: 18898, billions: 31.6, active: 3.5, mix: true, context: 262144, memGB: 32, gpu: true,
    good: ['reasoning', 'long'], cache: { per: 6144, slide: 0, window: 0 }, hosted: 'nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-BF16',
    repo: 'ggml-org/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-GGUF', rev: '75d8aba6a80eb9481ae3802f39ed8abb06d6e2e0',
    files: [{ name: 'NVIDIA-Nemotron-3.5-Lightning-30B-A3B-Q4_0.gguf', bytes: 18898091616, sha256: 'b09a3de2c7459c63590e23f4ddc52670d12dc7c28fd834e71cb6c917423b133b' }],
  },
  {
    id: 'muse-glimmer-30b', label: 'Muse Glimmer 30B', by: 'Meta', license: 'Apache-2.0', out: '2026-08-09', mb: 19246, billions: 27.9, active: 27.9, context: 131072, memGB: 32, gpu: true,
    good: ['reasoning', 'coding'], cache: { per: 13312, slide: 39936, window: 2048 }, hosted: 'meta-models/Muse-Glimmer-30B',
    repo: 'ggml-org/Muse-Glimmer-30B-GGUF', rev: '96ecc700c116fd2f173427a0518b0ad053666da0',
    files: [{ name: 'Muse-Glimmer-30B-Q4_K_M.gguf', bytes: 19246215104, sha256: '4d00a51abc32243c6a59253f727d9f6599936367e219f1c9dd5297d63a51b1b0' }],
  },

  // ---------- 48 GB and more ----------
  {
    id: 'gemma-4-31b', label: 'Gemma 4 31B', by: 'Google', license: 'Apache-2.0', out: '2026-03-11', mb: 17992, billions: 30.7, active: 30.7, context: 262144, memGB: 48, gpu: true,
    good: ['writing', 'reasoning', 'long'], cache: { per: 81920, slide: 819200, window: 1024 }, hosted: 'google/gemma-4-31B-it',
    repo: 'ggml-org/gemma-4-31B-it-GGUF', rev: 'f39d380138390ea246513ff0f087352f3cfc3a1b',
    files: [{ name: 'gemma-4-31B-it-Q4_0.gguf', bytes: 17992313088, sha256: '031dc1c5fa9c5a0abbf3c39c5173fb2af65f5ac2dc2a090268561d3c72dcd834' }],
  },
  {
    id: 'llama-3.3-70b', label: 'Llama 3.3 70B', by: 'Meta', license: 'Llama 3.3', out: '2024-11-26', mb: 42520, billions: 70.6, active: 70.6, context: 131072, memGB: 64, gpu: true, pick: true,
    good: ['writing', 'reasoning'], cache: { per: 327680, slide: 0, window: 0 }, hosted: 'meta-llama/Llama-3.3-70B-Instruct',
    repo: 'bartowski/Llama-3.3-70B-Instruct-GGUF', rev: 'b6c5c9f176f3279204034e1d16d393105e95cb88',
    files: [{ name: 'Llama-3.3-70B-Instruct-Q4_K_M.gguf', bytes: 42520398816, sha256: '32df3baccb556f9840059b2528b2dee4d3d516b24afdfb9d0c56ff5f63e3a664' }],
  },
  {
    id: 'gpt-oss-120b', label: 'GPT-OSS 120B', by: 'OpenAI', license: 'Apache-2.0', out: '2025-08-04', mb: 63387, billions: 116.8, active: 5.1, mix: true, context: 131072, memGB: 96, gpu: true, pick: true, reasoningEffort: true,
    good: ['reasoning', 'coding'], cache: { per: 36864, slide: 36864, window: 128 }, hosted: 'openai/gpt-oss-120b',
    repo: 'ggml-org/gpt-oss-120b-GGUF', rev: 'f59990363fbbb67f01bce03e5e7bf0929e3e320b',
    files: [{ name: 'gpt-oss-120b-MXFP4.gguf', bytes: 63387346208, sha256: '582bd40f6886200101f4c4ed9f25f3fe80cc14c86e9e2b37746cd8904a0c622d' }],
  },
]
// The one that runs anywhere it's offered: what's offered at all depends on it.
export const DEFAULT = 'gemma-4-e2b'
const SMALLEST = MODELS.find((m) => m.id === DEFAULT)
// How a model is named among the others (chatmodels.js): "bridge:<id>".
export const idOf = (mid) => `bridge:${mid}`
export const isOurs = (id) => /^bridge:/.test(String(id || ''))

// ---------- Custom GGUF models downloaded from Hugging Face ----------
const DIR = () => path.join(DATA, 'models', 'llm')
const CUSTOM_FILE = () => path.join(DIR(), 'custom.json')
const SAFE_ID_RE = /^[a-z0-9][a-z0-9._-]{1,90}$/
// The memory a computer needs to run it well, in GB: the curated ones have it; worked out for another
// (and for one saved by a version that guessed it from its size).
const needs = new Map()
const needsGB = (m) => {
  if (!m.custom && m.memGB) return m.memGB
  const k = `${m.id || ''}:${bytesOf(m)}`
  if (!needs.has(k)) needs.set(k, memoryFor(m))
  return needs.get(k)
}

function loadCustom() {
  try {
    const raw = JSON.parse(fs.readFileSync(CUSTOM_FILE(), 'utf8'))
    if (!Array.isArray(raw)) return []
    return raw.filter((m) => m && SAFE_ID_RE.test(m.id || '') && hub.REPO.test(m.repo || '') && Array.isArray(m.files) && m.files.length > 0)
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
// The other open models people get most (shared/open-models.json, which sync-models.mjs --open-models
// makes, every day): what Open Models lists beside those above, with what fits each to a computer, so
// it's all there at once and offline. Bridge AI hasn't tried them. One is downloaded as one from a
// search is (registerHfModel): its files are checked against Hugging Face first.
// BRIDGE_OPEN_MODELS (tests): another file in its place.
let listed = null
export function catalogue() {
  if (!listed) {
    try {
      const known = new Set(MODELS.flatMap((m) => [m.repo, m.label]))
      listed = JSON.parse(fs.readFileSync(process.env.BRIDGE_OPEN_MODELS || path.join(ROOT, 'shared', 'open-models.json'), 'utf8')).models
        .filter((m) => !known.has(m.repo) && !known.has(m.label))
        .map((m) => { const bytes = sum(m.files); return { ...m, id: customId(m.repo, m.files[0].name), mb: Math.max(1, Math.round(bytes / 1e6)), gpu: needsGraphics(bytes) } })
    } catch (e) { console.error(`Open Models' catalogue can't be read: ${e.message}`); listed = [] }
  }
  return listed
}
const inCatalogue = (id) => catalogue().find((m) => m.id === String(id || '').replace(/^bridge:/, '')) || null
// From this size, an answer takes many minutes on a processor alone.
const needsGraphics = (bytes) => bytes >= 3.5e9
const model = (id = DEFAULT) => allModels().find((m) => m.id === String(id || '').replace(/^bridge:/, '')) || null
export const findModel = (id) => model(id)
// Its name, for a model id ("bridge:gemma-4-e4b" -> "Gemma 4 E4B").
export const labelOf = (id) => model(id)?.label || null
export const thinksAs = (id) => !!model(id)?.reasoningEffort // it's told how much to think in its template's words

// Your settings (index.js): the model you picked in Open Models (llmModel), if any.
let conf = {}
export const configure = (c) => { conf = c || {} }
const picked = () => (allModels().some((m) => m.id === conf.llmModel) ? conf.llmModel : null)

const standIns = (() => { try { return JSON.parse(fs.readFileSync(process.env.BRIDGE_LLM_MODELS, 'utf8')) } catch { return {} } })()
for (const m of MODELS) if (Array.isArray(standIns[m.id]?.agents)) m.agents = standIns[m.id].agents
const filesOf = (m) => standIns[m.id]?.files || m.files
const dirOf = (m) => path.join(DIR(), m.id)
const urlOf = (m, f) => (process.env.BRIDGE_MODELS_URL && !m.custom ? `${hub.hub()}/${m.id}/${f.name}` : hub.fileUrl(m.repo, m.rev, f.path || f.name))
const size = (f) => { try { return fs.statSync(f).size } catch { return -1 } }
// Downloaded: every file there at its full size (each was checked against its SHA-256 before it got its name).
export const any = () => allModels().some((m) => have(m.id)) // one is downloaded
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
// Whether a build can run on this computer (m: machine()), as { ok, why, detail }: why, in words for
// anyone, and the cause as it is, for Details and the log. Pure, so tests can ask it about any computer. build: what came with the app ({ key, needs }), or null; probe: whether it
// loaded here ({ ok, error }), once it's been tried.
export function fitRuntime(m, { build = null, probe = null } = {}) {
  const no = (why, detail) => ({ ok: false, why, detail })
  if (!NEEDS[`${m.platform}-${m.arch}`] && !(m.platform === 'win32' && m.emulated)) return no('Models can\'t run on this kind of computer yet', `There's no llama.cpp build for ${m.platform} on ${m.arch}`)
  if (!build) return m.docker ? no('The Docker version of Bridge AI can\'t run models itself', 'llama.cpp isn\'t in the Docker image') : no('This copy of Bridge AI can\'t run models. The desktop app can', 'llama.cpp didn\'t come with this copy of Bridge AI')
  const need = build.needs || {}
  if (need.macos && m.platform === 'darwin' && m.os && !atLeast(m.os, need.macos)) return no(`Running models needs macOS ${need.macos} or later, and this computer has ${m.os}`, `llama.cpp was built for macOS ${need.macos}`)
  if (need.glibc && m.platform === 'linux' && !m.glibc) return no('This kind of Linux can\'t run models', 'llama.cpp needs a Linux with glibc (this one uses another C library)')
  if (need.glibc && m.platform === 'linux' && !atLeast(m.glibc, need.glibc)) return no('This Linux is too old to run models', `llama.cpp needs glibc ${need.glibc} or later; this Linux has ${m.glibc}`)
  if (probe && !probe.ok) return no('Models couldn\'t start on this computer', `llama.cpp doesn't load: ${probe.error}`)
  return { ok: true, why: null }
}
// A GPU llama.cpp can use here: Apple Silicon's (Metal), or one its device list names (Vulkan on
// Windows and Linux). Not an Intel Mac's: Metal there gives wrong answers, so it runs on the
// processor (start()). gpu: the GPU's name from the device list, once it's been asked.
export const gpuPath = (m, gpu) => !(m.platform === 'darwin' && m.arch === 'x64') && !!gpu
// What a model needs of the computer itself, build aside: { ok, why, code, level, ctx, need }. ok:
// it can be run here, well (level 'good') or with little memory left (level 'tight'); ctx: how many
// tokens it reads at a time here; need: the memory it takes then, in GB; code: what's missing
// ('memory' or 'gpu'). o: { gpu, gpuMB }, the GPU found and its memory, or none.
// (A computer without room for the smallest one Bridge AI suggests runs none.)
export function fitNeeds(mod, m, o = {}) {
  const f = fitOf(mod, m, o)
  if (f.level === 'no' || fitOf(SMALLEST, m, { gpu: o.gpu, gpuMB: o.gpuMB }).level === 'no') {
    const { least } = needsFor(mod, m, o, SMALLEST)
    return { ok: false, code: 'memory', ...f, level: 'no', why: `${mod.label} needs ${least ? `${least} GB` : 'more than 512 GB'} of memory; this computer has ${sizeGB(m.memGB)} GB` }
  }
  if (mod.gpu && !gpuPath(m, o.gpu)) return { ok: false, code: 'gpu', ...f, why: `${mod.label} needs a graphics chip Bridge AI can use. With this computer's processor alone, a meeting's notes would take many minutes`, detail: 'no GPU llama.cpp can use' }
  return { ok: true, why: null, ...f }
}
export function fitModel(mod, m, o = {}) {
  const need = fitNeeds(mod, m, o)
  if (!need.ok) return need
  const rt = fitRuntime(m, o)
  return rt.ok ? need : rt
}
export { sizeGB }
// The model recommended for this computer (m: machine(); gpu, gpuMB: the GPU found), and why: the
// largest pick (pick: true) that runs well here: a good fit, reading a fair amount at a time, and
// writing at least as fast as people read, on a computer with the memory it asks for, or with a
// graphics card that holds all of it. Where none does, the largest that fits, else the smallest that
// runs. { id, label, memGB, gpu, held, why: "16 GB of memory: Gemma 4 E4B" }, or null where
// none runs. Pure, so tests can ask it about any computer.
export function recommend(m, { gpu = null, gpuMB = null } = {}) {
  const o = { gpu, gpuMB }
  const runs = MODELS.map((x) => ({ x, f: fitNeeds(x, m, o) })).filter((r) => r.f.ok)
  if (!runs.length) return null
  const good = runs.filter((r) => r.f.level === 'good')
  const well = good.filter(({ x, f }) => (sizeGB(m.memGB) >= (x.memGB || 0) || allOnCard(x, m, o)) && f.ctx >= Math.min(16384, x.context) && (tokensPerSecond(x, m, { ...o, need: f.need }) ?? Infinity) * 0.75 >= PACE)
  const from = well.length ? well : good
  const best = (from.filter((r) => r.x.pick).at(-1) || from.at(-1) || runs[0]).x
  const onGpu = gpuPath(m, gpu)
  // Held back to a smaller one by the GPU, not the memory: said so.
  const held = !onGpu && MODELS.some((x) => x.gpu && fitOf(x, m, {}).level !== 'no')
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

let fitted = null // { at, ok, why, runtime: { ok, why }, bin, gpu, gpuMB, machine, models, recommended }
// What's offered here: the first build that came with the app and loads, on a computer with the
// memory for the smallest model, worked out again at most every 10 seconds; for each model, whether
// it runs here and why not (models), and the one recommended. The build is tried (its device list)
// only when this is asked: when Open Models or Settings › Model Providers looks, or once a model is
// here. Never at start. runtime: whether llama.cpp itself runs here, memory aside (the smoke test asks).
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
  // The GPU it would use: a graphics card with memory of its own before the processor's, the largest
  // of them.
  const devices = (use?.devices || []).filter((d) => !/^(BLAS|CPU)/i.test(d.id))
  const card = devices.filter((d) => gpuKind(m, d.name) === 'card').sort((a, b) => b.mb - a.mb)[0]
  const { name: gpu = null, mb: gpuMB = null } = card || devices[0] || {}
  const each = Object.fromEntries(allModels().map((x) => [x.id, rt.ok ? fitModel(x, m, { build: use, gpu, gpuMB }) : rt]))
  const r = each[DEFAULT]
  fitted = { at: Date.now(), ok: r.ok, why: r.why, detail: r.detail || null, runtime: { ok: rt.ok, why: rt.why, ...(rt.detail ? { detail: rt.detail } : {}) }, bin: use?.bin || null, gpu, gpuMB, machine: m, system: { ...NEEDS[keysFor(m)[0]], ...found[0]?.needs }, models: each, recommended: rt.ok ? recommend(m, { gpu, gpuMB }) : null }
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
  return m ? checkHere(f, m) : { ok: false, why: 'No such model' }
}
const checkHere = (f, m) => (f.runtime?.ok ? fitNeeds(m, f.machine, { gpu: f.gpu, gpuMB: f.gpuMB }) : f.runtime)
// The model you're offered first, and Bridge AI's jobs go to: the one you picked when it runs here, else the one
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
  const here = [...allModels()].reverse().filter((x) => have(x.id) && runsHere(f, x.id).ok)
  // (One that fits well before one that would leave little memory for the rest.)
  return here.find((x) => runsHere(f, x.id).level === 'good') || here[0] || null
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

// ---------- From Hugging Face (only when you ask) ----------
// Files beside a model that aren't one: what reads pictures for it, what a packager measured, and
// small ones that only help a larger one along.
const HF_AUX_FILE = /(^|\/)(mmproj|imatrix|mtp-|dflash-|dspark-|eagle3-|lilicorr-|draft-)/i
// How a file's numbers are packed, the one picked first: about 4 bits each keeps most of a model's
// quality in a quarter of its size. Under 4 bits only where nothing else fits.
const QUANT_ORDER = ['MXFP4', 'Q4_K_M', 'Q4_0', 'IQ4_XS', 'IQ4_NL', 'Q4_K_S', 'Q5_K_M', 'Q5_K_S', 'Q6_K', 'Q8_0', 'Q3_K_M', 'IQ3_M', 'Q2_K']
const ROUGH = /^(I?Q[1-3]_|TQ)/
const quantOf = (name) => {
  const m = /(MXFP4|NVFP4|Q[2-8]_[0K](?:_[SMLX]{1,2})?|IQ[1-4]_[A-Z]{1,3}|BF16|F16)/i.exec(name)
  return m ? m[1].toUpperCase() : null
}
const qRank = (q) => { const i = QUANT_ORDER.indexOf(q); return i >= 0 ? i : 99 }
// What was looked into lately, for an hour, so a search again (or Download after one) asks no more
// than it must: a repository's files at a version, and what a file says of its model.
const seen = new Map() // key -> { at, p }
function once(k, fn) {
  const was = seen.get(k)
  if (was && Date.now() - was.at < 60 * 60_000) return was.p
  const p = fn()
  seen.set(k, { at: Date.now(), p })
  p.catch(() => seen.delete(k))
  while (seen.size > 400) seen.delete(seen.keys().next().value)
  return p
}
const filesAt = (repo, rev, o) => once(`${repo}@${rev}`, () => hub.files(repo, rev, o))
const headOf = (repo, rev, f, o) => once(`${repo}@${rev}/${f}`, () => hub.readHead(repo, rev, f, o))
// Why a file can't be had however well it fits: what comes couldn't be checked against what was
// looked at (its SHA-256, at one commit), so it's never downloaded.
const NO_SUM = (name) => `Hugging Face lists no checksum for ${name}, so there's no way to check that the file that comes is the right one. Bridge AI doesn't download it. Pick another file, or the same model from someone else.`
const NO_REV = (name) => `Hugging Face doesn't say which version of ${name} this is, so there's no way to check that the file that comes is the right one. Bridge AI doesn't download it. Try the same model from someone else.`
// A repository's model files, split ones as one: [{ quant, rough, files: [{ name, path, bytes, sha256 }] }].
function groupsOf(tree) {
  const groups = new Map()
  for (const x of tree.filter((x) => /\.gguf$/i.test(x.path) && !HF_AUX_FILE.test(x.path))) {
    const base = path.posix.basename(x.path)
    const shard = /^(.+)-(\d{5})-of-(\d{5})\.gguf$/i.exec(base)
    const key = shard ? `${path.posix.dirname(x.path)}/${shard[1]}` : x.path
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push({ name: base, path: x.path, bytes: x.bytes, sha256: x.sha256, part: shard ? Number(shard[2]) : 1, of: shard ? Number(shard[3]) : 1 })
  }
  // (One with a part missing wouldn't load.)
  return [...groups.values()].filter((parts) => parts[0].of === 1 || parts.length === parts[0].of).map((parts) => {
    parts.sort((a, b) => a.part - b.part)
    const quant = quantOf(parts[0].name) || quantOf(parts[0].path) || ''
    return { quant, rough: ROUGH.test(quant), files: parts.map(({ name, path: p, bytes, sha256 }) => ({ name, ...(p !== name ? { path: p } : {}), bytes, ...(sha256 ? { sha256 } : {}) })) }
  })
}
const sum = (files) => files.reduce((n, f) => n + f.bytes, 0)
// The one of them for most computers, which is the one the list names (scripts/openmodels.mjs).
export const bestFile = (tree) => groupsOf(tree).filter((g) => qRank(g.quant) < 99).sort((a, b) => qRank(a.quant) - qRank(b.quant) || sum(a.files) - sum(b.files))[0] || null
// A model's own numbers, from its file's size, how many it says it has (params) and what the file
// says (gguf.js factsOf): billions, and how many are at work for each word.
export function sized(bytes, params, facts) {
  const billions = Math.max(0.1, Math.round((params ? params / 1e9 : bytes / 0.6e9) * 10) / 10)
  const part = facts?.experts ? 0.1 + 0.9 * (facts.experts.used / facts.experts.all) : 1
  return { billions, active: Math.max(0.1, Math.round(billions * part * 10) / 10) }
}
// Why a model can't be used here at all, whatever the computer: { code, why }, or null.
function notHere(arch, talks, label) {
  if (talks === false || NOT_TALK.has(arch)) return { code: 'notalk', why: `${label} isn't a model to chat with.` }
  if (arch && !RUNS.has(arch)) return { code: 'new', why: `${label} is of a kind this version of Bridge AI can't run yet.` }
  return null
}
// A repository's model files (split ones as one), each with how it fits this computer, the one
// picked by itself first: recommended.
function entriesOf(info, tree, f, facts) {
  const existing = new Set(allModels().filter((m) => have(m.id)).map((m) => `${m.repo}:${m.files?.[0]?.name}`))
  const entries = []
  for (const { quant, files } of groupsOf(tree)) {
    const bytes = sum(files)
    const first = files[0].name
    const mod = {
      id: customId(info.repo, first), label: info.name, custom: true, bytes, gpu: needsGraphics(bytes), context: facts?.context || info.context || null,
      ...(facts?.cache ? { cache: facts.cache } : {}), ...sized(bytes, info.params, facts),
    }
    const check = checkHere(f, mod)
    const unsure = files.find((p) => !p.sha256)
    entries.push({
      id: mod.id, label: info.name, quant: quant || 'GGUF', file: first, parts: files.length, bytes, mb: Math.round(bytes / 1e6), gpu: mod.gpu,
      fits: check.ok && !unsure, why: unsure ? NO_SUM(unsure.name) : check.why, ...(unsure ? { noSum: true } : {}), ...(ROUGH.test(quant) ? { rough: true } : {}), ...fitShape(mod, check, f), have: existing.has(`${info.repo}:${first}`),
      files,
    })
  }
  const place = (e) => (!e.fits ? 4 : (e.level === 'tight' ? 1 : 0) + (ROUGH.test(e.quant) ? 2 : 0))
  entries.sort((a, b) => place(a) - place(b) || qRank(a.quant) - qRank(b.quant) || a.bytes - b.bytes)
  if (entries[0]?.fits) entries[0].recommended = true
  return entries
}
// The file to show for one that's too big here: the one it would be if it weren't.
const pickOf = (entries) => entries.find((e) => e.recommended) || [...entries].sort((a, b) => !!a.noSum - !!b.noSum || ROUGH.test(a.quant) - ROUGH.test(b.quant) || qRank(a.quant) - qRank(b.quant) || a.bytes - b.bytes)[0] || null

// What a search finds: each model with who made it, whether it runs here and how well, what it needs,
// and the file picked for this computer by itself. Models that aren't for chatting are left out (left:
// how many). Only called when you ask for a search of Hugging Face.
const LOOK_INTO = 10
export async function searchHub({ q = '' } = {}) {
  const found = await hub.search({ q })
  const f = await fit()
  const talk = found.filter((m) => m.talks !== false && !NOT_TALK.has(m.arch))
  const results = await Promise.all(talk.slice(0, LOOK_INTO).map(async (m) => {
    const out = { ...m, talks: undefined, params: undefined, url: hub.repoUrl(m.repo) }
    const no = notHere(m.arch, m.talks, m.name)
    if (no) return { ...out, ...no }
    if (!m.rev) return { ...out, code: 'norev', why: NO_REV(m.name) }
    try {
      // (None of this with your key: a search never has it.)
      const tree = await filesAt(m.repo, m.rev, { noKey: true })
      const rough = pickOf(entriesOf(m, tree, f, null))
      if (!rough) return { ...out, code: 'nofile', why: `${m.name} has no file Bridge AI can run.` }
      if (rough.noSum) return { ...out, code: 'nosum', why: rough.why }
      // (A model you have to be let in to doesn't say more until you are: its size says enough.)
      const facts = await headOf(m.repo, m.rev, rough.files[0].path || rough.files[0].name, { noKey: true }).catch(() => null)
      const no2 = notHere(facts?.arch, facts?.chat, m.name)
      if (no2) return { ...out, ...no2 }
      return { ...out, pick: facts?.cache ? pickOf(entriesOf(m, tree, f, facts)) : rough }
    } catch (e) { return { ...out, code: e.code || 'hub', why: e.message } }
  }))
  // What runs here first, as Hugging Face ordered it; then what's too big; then what can't be run.
  const place = (r) => (r.pick?.fits ? 0 : r.pick ? 1 : 2)
  return { results: results.map((r, i) => [r, i]).sort(([a, i], [b, j]) => place(a) - place(b) || i - j).map(([r]) => r).filter((r) => r.code !== 'notalk'), left: found.length - talk.length + results.filter((r) => r.code === 'notalk').length }
}

// One repository's model files, each with how it fits this computer. Only called when you look into
// a model (Choose a file).
export async function listHfFiles(rawRepo) {
  const repo = String(rawRepo || '').trim().replace(/^https?:\/\/huggingface\.co\//i, '').replace(/\/+$/, '')
  if (!hub.REPO.test(repo)) throw new Error('Enter a Hugging Face repository as owner/model-name')
  const f = await fit()
  const info = await hub.repoInfo(repo)
  if (!info.rev) throw Object.assign(new Error(NO_REV(info.name)), { code: 'norev' })
  const tree = await filesAt(repo, info.rev)
  const first = pickOf(entriesOf(info, tree, f, null))
  const facts = first ? await headOf(repo, info.rev, first.files[0].path || first.files[0].name).catch(() => null) : null
  const no = notHere(facts?.arch || info.arch, facts?.chat ?? info.talks, info.name)
  return { repo, rev: info.rev, name: info.name, author: repo.split('/')[0], by: info.by, packager: info.packager, basedOn: info.basedOn, license: info.license, gated: info.gated, url: hub.repoUrl(repo), context: facts?.context || info.context || 32768, ...(no || {}), files: no ? [] : entriesOf(info, tree, f, facts) }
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

// A model from Hugging Face put among this computer's (custom.json), so it's downloaded, listed,
// used and removed as the curated ones are. spec: { repo, rev, files: [{ name, path, bytes, sha256 }] },
// as listHfFiles gave it, held to what it can be all the same: a commit (never a branch, which can
// change as it downloads) and, for each file, the SHA-256 Hugging Face lists for it there. What's
// shown of it (its name, maker, licence) and what decides whether it fits come from Hugging Face and
// the file itself, asked here, not from who's asking.
export async function registerHfModel(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('Missing Hugging Face model details')
  const repo = String(spec.repo || '').trim()
  if (!hub.REPO.test(repo)) throw new Error('Invalid Hugging Face repository')
  const rev = String(spec.rev || '').trim()
  if (!hub.REV.test(rev)) throw Object.assign(new Error(NO_REV(hub.nameOf(repo))), { code: 'norev' })
  if (!Array.isArray(spec.files) || !spec.files.length || spec.files.length > 32) throw new Error('Invalid model file list')
  const files = []
  const names = new Set()
  for (const x of spec.files) {
    const rawPath = String(x?.path || x?.name || '').trim()
    if (!rawPath || rawPath.length > 300 || rawPath.startsWith('/') || rawPath.includes('..') || /[\\\u0000-\u001f]/.test(rawPath) || !/\.gguf$/i.test(rawPath)) throw new Error(`Invalid GGUF file path: ${rawPath.slice(0, 120)}`)
    const name = path.posix.basename(rawPath)
    if (!name || names.has(name)) throw new Error(`Duplicate GGUF file name: ${name}`)
    names.add(name)
    const bytes = Number(x?.bytes)
    if (!Number.isFinite(bytes) || bytes <= 0) throw new Error(`Invalid size for ${name}`)
    const sha256 = x?.sha256 && hub.SHA.test(String(x.sha256)) ? String(x.sha256).toLowerCase() : null
    files.push({ name, ...(rawPath !== name ? { path: rawPath } : {}), bytes, ...(sha256 ? { sha256 } : {}) })
  }
  const bytes = files.reduce((n, x) => n + x.bytes, 0)
  const id = customId(repo, files[0].name)
  const existing = allModels().find((m) => m.id === id)
  if (existing && (have(id) || checkable(existing))) return existing
  const info = await hub.repoInfo(repo)
  // Its files as Hugging Face has them at that version: one it doesn't have, or of another size, isn't taken.
  const tree = await filesAt(repo, rev)
  for (const x of files) {
    const at = tree.find((y) => y.path === (x.path || x.name))
    if (!at || at.bytes !== x.bytes || (at.sha256 && x.sha256 && at.sha256 !== x.sha256)) throw new Error(`${info.name} has changed on Hugging Face since you looked. Search for it again.`)
    if (!at.sha256) throw Object.assign(new Error(NO_SUM(x.name)), { code: 'nosum' })
    x.sha256 = at.sha256
  }
  const facts = await headOf(repo, rev, files[0].path || files[0].name)
  if (!facts.gguf) throw new Error(`${files[0].name} isn't a model file Bridge AI can run`)
  const no = notHere(facts.arch || info.arch, facts.chat ?? info.talks, info.name)
  if (no) throw Object.assign(new Error(no.why), { code: no.code })
  const quant = quantOf(files[0].name)
  // (One of the catalogue's keeps the name and the numbers it had in the list.)
  const c = inCatalogue(id)
  const name = c?.label || info.name
  // (Its plain name; with how it's packed where another of the same name is here.)
  const label = allModels().some((m) => m.label === name) && quant ? `${name.slice(0, 80 - quant.length - 3)} (${quant})` : name
  const entry = {
    id, label, by: info.by, ...(info.packager ? { packager: info.packager } : {}), ...(info.from ? { from: info.from } : {}), ...(info.basedOn ? { basedOn: info.basedOn } : {}), license: info.license, ...(info.gated ? { gated: true } : {}),
    mb: Math.max(1, Math.round(bytes / 1e6)), ...sized(bytes, info.params, facts), ...(c ? { active: c.active, ...(c.mix ? { mix: true } : {}), good: c.good, out: c.out } : {}),
    context: Math.min(1e7, Math.max(512, facts.context || info.context || 32768)), gpu: needsGraphics(bytes),
    ...(facts.cache ? { cache: facts.cache } : {}), custom: true, repo, rev, files,
  }
  entry.memGB = needsGB(entry)
  const f = await fit()
  const here = checkHere(f, entry)
  if (!here.ok) throw new Error(here.why || 'This model can\'t run on this computer')
  saveCustom([...loadCustom().filter((x) => x.id !== id), entry])
  changed()
  return entry
}

// ---------- The download ----------
const downloads = new Map() // id -> { got, total, rate, error, code, url, stop, done }
const hashOf = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256')
  fs.createReadStream(file).on('data', (b) => h.update(b)).on('end', () => resolve(h)).on('error', reject)
})
// Nothing for this long is a download that's stopped coming. (However long the whole of it takes:
// 60 GB on a slow line is most of a day.)
const STALL_MS = Number(process.env.BRIDGE_LLM_STALL_MS) || 60_000
// Whether what comes of a model can be checked: each of its files with its SHA-256, at one commit.
const checkable = (m) => hub.REV.test(m.rev || '') && filesOf(m).every((f) => hub.SHA.test(f.sha256 || ''))
// One file: picked up where an earlier try stopped (its .part, asked for the rest), checked against
// its SHA-256 as a whole, and thrown away when it doesn't match.
async function fetchFile(m, f, d) {
  const dest = path.join(dirOf(m), f.name)
  if (size(dest) === f.bytes) { d.got += f.bytes; return }
  const tmp = `${dest}.part`
  let at = Math.max(0, size(tmp))
  if (at > f.bytes) { fs.rmSync(tmp, { force: true }); at = 0 }
  d.got += at
  let h = at ? await hashOf(tmp) : crypto.createHash('sha256')
  if (d.stop.signal.aborted) throw new Error('stopped')
  if (at < f.bytes) {
    const still = new AbortController()
    let timer = null
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => still.abort(), STALL_MS) }
    alive()
    let out = null
    let failed = null // why the file couldn't be written to: a full disk, say
    try {
      const res = await hub.get(urlOf(m, f), { headers: at ? { range: `bytes=${at}-` } : {}, signal: AbortSignal.any([d.stop.signal, still.signal]) })
      if (!res.ok || !res.body) { await res.body?.cancel().catch(() => {}); throw hub.refused(res, { repo: m.repo, name: m.label }) }
      if (at && res.status !== 206) { d.got -= at; at = 0; h = crypto.createHash('sha256') }
      out = fs.createWriteStream(tmp, { flags: at ? 'a' : 'w' })
      out.on('error', (e) => { failed ||= e; d.stop.signal.aborted || still.abort() })
      let tick = { at: Date.now(), got: d.got }
      for await (const chunk of res.body) {
        alive()
        if (failed) throw failed
        // Never more than it said it is, whatever's sent.
        if (at + chunk.length > f.bytes) throw new Error(`The download of ${f.name} was larger than Hugging Face says it is, so it was stopped. Try again.`)
        at += chunk.length
        d.got += chunk.length
        h.update(chunk)
        const t = Date.now()
        if (t - tick.at >= 1000) { const now = ((d.got - tick.got) / (t - tick.at)) * 1000; d.rate = d.rate ? d.rate * 0.7 + now * 0.3 : now; tick = { at: t, got: d.got } }
        if (!out.write(chunk)) await new Promise((r) => { const go = () => { out.off('drain', go); out.off('error', go); r() }; out.once('drain', go); out.once('error', go) })
      }
    } catch (e) {
      // (The file first: it stops what's coming, which then reads as Hugging Face going quiet.)
      if (failed && !d.stop.signal.aborted) throw failed
      if (still.signal.aborted && !d.stop.signal.aborted) throw e.code && e.code !== 'ABORT_ERR' && e.name !== 'AbortError' ? e : new Error('Nothing has come from Hugging Face for a minute, so the download stopped. Try again, and it carries on from there.')
      throw e
    } finally {
      clearTimeout(timer)
      if (out) await new Promise((resolve) => { if (out.destroyed) resolve(); else out.end((e) => { failed ||= e; resolve() }) })
    }
    if (failed ||= out.errored) throw failed
    if (size(tmp) !== f.bytes) throw new Error('The download was cut short; try again')
  }
  if (h.digest('hex') !== f.sha256) {
    fs.rmSync(tmp, { force: true })
    throw new Error(`The download of ${f.name} didn't match its checksum, so it was thrown away. Try again.`)
  }
  fs.renameSync(tmp, dest)
}
// What's still to come of a model's files.
const leftOf = (m) => filesOf(m).reduce((n, x) => (size(path.join(dirOf(m), x.name)) === x.bytes ? n : n + Math.max(0, x.bytes - Math.max(0, size(path.join(dirOf(m), `${x.name}.part`))))), 0)
const roomSaid = (bytes) => (bytes >= 20e9 ? `${Math.round(bytes / 1e9)} GB` : bytes >= 10e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`)
// Only ever from you (a Download button: Open Models', or where Tidy what I say needs it,
// src/dictation/Tidy.jsx): nothing else in Bridge AI calls this. No id: the chosen one.
export async function fetchModel(mid) {
  const c = mid && !model(mid) ? inCatalogue(mid) : null
  const m = c ? await registerHfModel(c) : mid ? model(mid) : await chosen()
  if (!m) throw new Error('No such model')
  const id = m.id
  if (have(id) || (downloads.has(id) && !downloads.get(id).error)) return id
  // (One put on the list before that was asked for: from its page again, with its checksums.)
  if (!checkable(m)) throw Object.assign(new Error(`${m.label} was added without its checksums, so there's no way to check that the file that comes is the right one. Remove it, then search for it again.`), { code: 'nosum' })
  const f = await fit()
  const here = runsHere(f, id)
  if (!here.ok) throw new Error(here.why || 'The local model can\'t run on this computer')
  const files = filesOf(m)
  const d = { got: 0, total: files.reduce((n, x) => n + x.bytes, 0), rate: 0, error: null, stop: new AbortController() }
  downloads.set(id, d)
  d.done = (async () => {
    let url = urlOf(m, files[0])
    try {
      fs.mkdirSync(dirOf(m), { recursive: true })
      // Room for it first: what's still to come (of any others coming too), and a little over.
      const left = leftOf(m)
      const others = [...downloads].reduce((n, [x, o]) => (x !== id && !o.error && model(x) ? n + leftOf(model(x)) : n), 0)
      const free = await freeBytes(DIR())
      if (free != null && free < left + others + 200e6) throw Object.assign(new Error(`Not enough free space: ${m.label} needs ${roomSaid(left + 200e6)}, and there's ${free >= 20e9 ? `${Math.floor(free / 1e9)} GB` : `${Math.floor(free / 1e6)} MB`} free${others ? ', some of it for another download' : ''}.`), { code: 'space' })
      for (const x of files) { url = urlOf(m, x); await fetchFile(m, x, d) }
      downloads.delete(id)
      changed()
    } catch (e) {
      if (d.stop.signal.aborted) { if (downloads.get(id) === d) downloads.delete(id) } else { d.error = downloadError(e, url); d.code = e.code === 'ENOSPC' ? 'space' : e.code || null; d.url = e.url || null }
    }
  })()
  return id
}
// A download going, or stopped by a problem (error, and code: 'gated' with url, the page to go to;
// 'space'): { percent, got, total, seconds (left), error, code, url }, or null.
const part = (got, total) => ({ percent: total ? Math.min(100, Math.floor((got / total) * 100)) : 0, got, total })
export const downloading = (id = DEFAULT) => { const d = downloads.get(model(id)?.id); return d ? { ...part(d.got, d.total), seconds: d.rate > 0 && !d.error ? Math.round((d.total - d.got) / d.rate) : null, error: d.error, ...(d.code ? { code: d.code } : {}), ...(d.url ? { url: d.url } : {}) } : null }
// One paused, or that Bridge AI quit during: what came is there, for Resume to go on from:
// { percent, got, total }, or null.
export function paused(id = DEFAULT) {
  const m = model(id)
  if (!m || downloads.has(m.id) || size(dirOf(m)) < 0) return null
  const total = filesOf(m).reduce((n, x) => n + x.bytes, 0)
  const left = leftOf(m)
  return left > 0 && left < total ? part(total - left, total) : null
}
export const downloaded = (id = DEFAULT) => downloads.get(model(id)?.id)?.done || Promise.resolve()
// Paused: it stops, and what came stays for Resume (fetchModel again).
export async function pauseModel(mid) {
  const m = model(mid)
  if (!m) throw new Error('No such model')
  const d = downloads.get(m.id)
  if (d) { d.stop.abort(); await d.done; if (downloads.get(m.id) === d) downloads.delete(m.id) }
  return m.id
}
// Stops it first if it's running, and its download if one is going (Windows won't delete a file in
// use): Remove, and a download's Cancel. No id: the chosen one. One from Hugging Face leaves the list too.
export async function removeModel(mid) {
  const m = mid ? model(mid) : await chosen()
  if (!m) throw new Error('No such model')
  await pauseModel(m.id)
  if (server?.model === m.id) await stop()
  fs.rmSync(dirOf(m), { recursive: true, force: true })
  if (m.custom) saveCustom(loadCustom().filter((x) => x.id !== m.id))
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
let server = null // { proc, model, at, key, ctx, short, idleMs, ready, busy, idle, err }
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer()
  s.once('error', reject)
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) })
})
// Where it listens: a socket in a new folder only you can open, where no other account on the computer
// can take its place and answer for it, or hear what it's asked. { socketPath, dir }. (In the
// temporary folder: a socket's path can't be long, and the data folder's can be.) On Windows, which it
// has no sockets for, and where no folder is short enough, a port on 127.0.0.1: { port }, trusted only
// once it's the process started here that listens on it (its).
const SOCKET_MAX = process.platform === 'linux' ? 107 : 103
async function place() {
  if (!IS_WIN && process.env.BRIDGE_LLAMA_PORT !== '1') { // (BRIDGE_LLAMA_PORT: a test's)
    for (const base of [os.tmpdir(), '/tmp']) {
      // (A comma would be two addresses to it.)
      if (base.includes(',') || Buffer.byteLength(path.join(base, 'bridge-llm-XXXXXX', 'llm.sock')) > SOCKET_MAX) continue
      try { const dir = fs.mkdtempSync(path.join(base, 'bridge-llm-')); return { socketPath: path.join(dir, 'llm.sock'), dir } } catch { /* the next */ }
    }
  }
  return { port: await freePort() }
}
const clear = (at) => { if (at.dir) try { fs.rmSync(at.dir, { recursive: true, force: true }) } catch { /* the system's cleaner's */ } }
// Whether it's our own process that listens there. (Another program could have taken the port in the
// moment between its being found free and llama-server's asking for it.)
export function listenersIn(out, port, win = IS_WIN) {
  if (!win) return [...String(out).matchAll(/^p(\d+)$/gm)].map((m) => Number(m[1]))
  return String(out).split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((c) => c[0] === 'TCP' && c[1] === `127.0.0.1:${port}` && c[2] === '0.0.0.0:0').map((c) => Number(c.at(-1)))
}
const its = (at, pid) => (at.dir ? Promise.resolve(true) : new Promise((resolve) => {
  const [cmd, args] = IS_WIN ? ['netstat', ['-ano', '-p', 'TCP']] : ['lsof', ['-nP', `-iTCP@127.0.0.1:${at.port}`, '-sTCP:LISTEN', '-Fp']]
  execFile(cmd, args, { timeout: 5000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (_err, out) => { const who = listenersIn(out, at.port); resolve(who.length > 0 && who.every((p) => p === pid)) })
}))
const addressOf = (at) => (at.dir ? 'http://localhost' : `http://127.0.0.1:${at.port}`)
const asking = (at) => (url, o) => localFetch(url, { ...o, ...(at.dir ? { socketPath: at.socketPath } : {}) })
// How much it reads at a time at most, before its memory is looked at (modelfit.js).
export const contextFor = mostContext
// A model as it runs here: { ok, why, level, ctx, need }. o.ctx: reading at least this many tokens at
// a time (as many as it can, where it can't read that many).
async function plan(m, o = {}) {
  const f = await fit()
  if (!o.ctx || !f.runtime.ok) return runsHere(f, m.id)
  const usual = runsHere(f, m.id)
  return usual.ok && usual.ctx >= Math.min(o.ctx, m.context) ? usual : fitNeeds(m, f.machine, { gpu: f.gpu, gpuMB: f.gpuMB, ctx: o.ctx })
}
// The memory a model would take (roomToStart) against what's free now: { need, free, smaller } (GB)
// when that's too little (it would take what other apps have open, and the computer would slow down),
// else null.
// smaller: the largest other one that's downloaded and fits in what's free, to offer instead. agent:
// { kind, ctx }, for one that's marked for that agent, reading that much at a time.
async function shortOf(m, need, back = 0, agent = null) {
  const now = need ? await freeMemory().catch(() => null) : null
  const free = now == null ? null : now + back
  if (free == null || roomToStart(need) <= free) return null
  const f = await fit()
  const others = allModels().filter((x) => x.id !== m.id && have(x.id) && (!agent || (x.agents?.includes(agent.kind) && x.context >= agent.ctx)))
  const less = (await Promise.all(others.map(async (x) => ({ x, here: agent ? await fitsAt(x.id, agent.ctx) : runsHere(f, x.id) }))))
    .filter((y) => y.here?.ok && y.here.need < need && roomToStart(y.here.need) <= free)
    .sort((a, b) => b.here.need - a.here.need)[0]?.x
  return { need: roomToStart(need), free, smaller: less ? { id: less.id, label: less.label } : null }
}
export async function stop() {
  const s = server
  server = null
  if (!s) return
  clearTimeout(s.idle)
  s.stopped = true
  try { s.proc.kill() } catch { /* gone */ }
  await new Promise((r) => (s.proc.exitCode !== null || s.proc.signalCode ? r() : s.proc.once('exit', r)))
}
process.on('exit', () => { if (!server) return; try { server.proc.kill() } catch { /* gone */ } clear(server.at); forget(server.proc.pid) })

// Which llama-server is running, and for whom: it doesn't end by itself when Bridge AI's server is
// killed or crashes, and would keep its memory, with the next one's model loaded beside it. So one
// whose server is gone is ended, as Bridge AI starts and before any other is started (leftBehind).
const MARK = () => path.join(DIR(), 'running.json')
const note = (pid, at) => { try { ensureDir(DIR()); writeFileAtomic(MARK(), `${JSON.stringify({ pid, by: process.pid, at })}\n`, { mode: 0o600 }) } catch { /* a full disk: it's only ended when this is */ } }
const forget = (pid) => { try { if (JSON.parse(fs.readFileSync(MARK(), 'utf8')).pid === pid) fs.unlinkSync(MARK()) } catch { /* none */ } }
const alive = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
const lineOf = (pid) => new Promise((r) => {
  const [cmd, args] = IS_WIN ? ['tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']] : ['ps', ['-ww', '-o', 'command=', '-p', String(pid)]]
  execFile(cmd, args, { timeout: 5000, windowsHide: true }, (_e, out) => r(String(out || '')))
})
export async function leftBehind() {
  let r = null
  try { r = JSON.parse(fs.readFileSync(MARK(), 'utf8')) } catch { return false }
  if (!Number.isInteger(r?.pid) || r.pid < 2 || r.by === process.pid || alive(r.by)) return false
  // (Still that very program, by what it was started with: its number may be another's by now.)
  const as = r.at?.dir ? r.at.socketPath : `--port ${r.at?.port} `
  const same = async () => alive(r.pid) && (await lineOf(r.pid)).includes(IS_WIN ? 'llama-server' : as)
  const was = await same()
  for (const sig of ['SIGTERM', 'SIGKILL']) {
    if (!(await same())) break
    try { process.kill(r.pid, sig) } catch { /* gone */ }
    for (let i = 0; i < 30 && alive(r.pid); i++) await new Promise((x) => setTimeout(x, 100))
  }
  if (r.at?.dir && /^bridge-llm-/.test(path.basename(r.at.dir))) clear(r.at)
  try { fs.unlinkSync(MARK()) } catch { /* gone */ }
  if (was) console.log('The local model was still loaded from before Bridge AI stopped: let go')
  return was
}

// llama-server started with model m. o: { ctx, idleMs } (use(), below).
async function start(m, o = {}) {
  const f = await fit()
  if (!f.ok || !f.bin) throw Object.assign(new Error(f.why || 'The local model can\'t run on this computer'), { code: 'not_here' })
  // Never one the computer hasn't the memory for: it would use its disk for memory, and stop being
  // of use for anything else.
  const here = await plan(m, o)
  if (!here.ok) throw Object.assign(new Error(o.ctx && runsHere(f, m.id).ok ? `${m.label} can't read that much at a time on this computer: it would take about ${Math.ceil(here.need)} GB of memory` : here.why), { code: 'not_here' })
  if (!have(m.id)) throw Object.assign(new Error(`${m.label} isn't downloaded. Download it in ${placeEn('openModels')}.`), { code: 'not_downloaded' })
  await leftBehind()
  // One that fits this computer and not what's free right now is started, and said, with a smaller
  // one that's here (status(), "Loading the local model…", and in the chat). Open Models asks first.
  const short = await shortOf(m, here.need)
  const at = await place()
  const key = crypto.randomBytes(24).toString('hex')
  const ctx = here.ctx || contextFor(f.machine.memGB, m)
  const args = ['-m', path.join(dirOf(m), filesOf(m)[0].name), ...(at.dir ? ['--host', at.socketPath] : ['--host', '127.0.0.1', '--port', String(at.port)]), '-c', String(ctx), '-np', '1', '--alias', 'bridge', '--no-webui', '--cache-ram', String(spareMB(f.machine, here.need || 0, await freeMemory().catch(() => null)))]
  // Metal on an Intel Mac's GPU gives wrong answers (llama.cpp #30702): the processor there.
  if (f.machine.platform === 'darwin' && f.machine.arch === 'x64') args.push('-ngl', '0')
  const [cmd, argv, more] = command(f.bin, args)
  const proc = spawn(cmd, argv, { cwd: path.dirname(f.bin), env: { ...envFor(f.bin), ...more, LLAMA_API_KEY: key }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
  const me = { proc, model: m.id, at, key, ctx, need: here.need || 0, short, idleMs: o.idleMs, busy: 0, err: '', started: Date.now() }
  proc.stderr.on('data', (b) => { me.err = (me.err + b).slice(-3000) })
  proc.on('error', (e) => { me.err += `\n${e.message}` })
  if (proc.pid) note(proc.pid, at)
  proc.on('exit', () => { clearTimeout(me.idle); clear(at); forget(proc.pid); if (server === me) server = null })
  me.ready = (async () => {
    const end = Date.now() + 3 * 60_000 // a big model from a slow disk
    while (Date.now() < end) {
      if (proc.exitCode !== null || proc.signalCode) throw Object.assign(new Error(`${m.label} stopped as it loaded: ${me.err.trim().split('\n').filter(Boolean).pop() || proc.exitCode || proc.signalCode}`), { code: 'stopped' })
      let up = false
      try { up = (await asking(at)(`${addressOf(at)}/health`, { signal: AbortSignal.timeout(1000) })).ok } catch { /* not up yet */ }
      if (up) {
        if (await its(at, proc.pid)) return
        if (proc.exitCode === null && !proc.signalCode) throw Object.assign(new Error('Another program took the address the model was to answer at. Try again.'), { code: 'taken' })
      }
      await new Promise((r) => setTimeout(r, 250))
    }
    throw Object.assign(new Error(`${m.label} took too long to load`), { code: 'stopped' })
  })()
  server = me
  if (short) letGo.changed() // (said with "Loading the model…")
  try { await me.ready } catch (e) { if (server === me) await stop(); throw e }
  return me
}
// (Its socket taken away, by something that empties temporary folders: nobody can ask it any more.)
const live = (s) => s && !s.stopped && s.proc.exitCode === null && !s.proc.signalCode
const reached = (s) => !s.at.dir || fs.existsSync(s.at.socketPath)
// Unused for a while from now: the model's memory goes back. (Asked to let go while it worked:
// now.)
function idleLater(s) {
  clearTimeout(s.idle)
  if (letGo.doneNow('llm')) { stop().then(() => letGo.idle('llm', 'after')); return }
  const wait = s.idleMs === undefined ? idleMs() : s.idleMs
  if (wait == null) return
  s.idle = setTimeout(() => { if (server === s && !s.busy) stop().then(() => letGo.idle('llm')) }, wait)
  s.idle.unref?.()
}
let starting = null // { model, ctx, p }
// llama-server with model m, started if need be. Another model loaded finishes what it's doing and
// makes way first: two at once could take more memory than the computer has. So does the same one
// when it's asked to read more at a time (o.ctx) than it was started with.
async function running(m, o = {}) {
  const enough = (ctx) => !o.ctx || ctx >= Math.min(o.ctx, m.context)
  for (;;) {
    if (starting) {
      if (starting.model === m.id && enough(starting.ctx)) return starting.p
      await starting.p.catch(() => {})
      continue
    }
    if (live(server) && server.model === m.id && enough(server.ctx)) {
      await server.ready
      if (server && !reached(server)) { while (live(server) && server.busy) await new Promise((r) => setTimeout(r, 200)); await stop(); continue }
      if (o.idleMs !== undefined) server.idleMs = o.idleMs
      return server
    }
    if (live(server)) {
      while (live(server) && server.busy) await new Promise((r) => setTimeout(r, 200))
      await stop()
      continue
    }
    const me = { model: m.id, ctx: o.ctx || 0, p: null }
    me.p = start(m, o).finally(() => { if (starting === me) starting = null; letGo.changed() })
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
  throw Object.assign(new Error(`${c?.label || 'The local model'} isn't downloaded. Download it in ${placeEn('openModels')}.`), { code: 'not_downloaded' })
}
// Runs fn({ url, key, ctx, model, fetch, at }) against llama-server running that model (id; none: the
// one in use), starting it first if need be: asked with that fetch, or as http.request takes at. One
// that stops in the middle (a crash, or the computer short of memory) is started again and asked
// again, once; a second stop is said as it is.
// o: how it's run, for a job that needs it otherwise: ctx, how many tokens it must read at a time (a
// coding agent's); idleMs, how long it stays loaded after its last answer (null: until it's let go
// or another model is asked for). Neither: as Settings › What Bridge AI Uses says, and as much as
// fits this computer well. It's kept loaded while fn runs.
const dropped = (e) => /fetch failed|ECONNRESET|ECONNREFUSED|ENOENT|EPIPE|socket hang up|other side closed|terminated|UND_ERR_SOCKET/i.test(`${e?.message} ${e?.code || ''} ${e?.cause?.code || ''} ${e?.cause?.message || ''}`)
// A chat is a process of its own (chatagent.js) and never runs llama-server itself, which could load
// a model beside the one an agent is on: more memory than there is. It asks the server's (localchat.js).
let through = null
export const askThrough = (ask) => { through = ask }
export async function use(fn, id, o = {}) {
  const m = await wanted(id)
  if (through) return through(fn, idOf(m.id), o)
  for (let tries = 0; ; tries++) {
    const s = await running(m, o)
    s.busy++
    clearTimeout(s.idle)
    try {
      return await fn({ url: addressOf(s.at), key: s.key, ctx: s.ctx, model: s.model, fetch: asking(s.at), at: s.at.dir ? { socketPath: s.at.socketPath } : { host: '127.0.0.1', port: s.at.port } })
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
  if (!m || through || (live(server) && server.model === m.id) || starting || !have(m.id) || !runsHere(await fit(), m.id).ok) return false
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
  if (live(server) && server.model === m?.id) return server.ctx
  return (m && runsHere(await fit(), m.id).ctx) || contextFor((await machine()).memGB, m)
}
// The one loading or loaded without as much memory free as it takes: { model, need, free, smaller }, or null.
export const shortNow = () => (live(server) && server.short ? { model: server.model, ...server.short } : null)

// ---------- How fast it is here ----------
// Tokens a second as measured on this computer, kept beside the models (speeds.json): { id: { read,
// write, gpu } }. chatmodels.js says each answer's; a lone slow one (the computer was busy) counts a
// third, as the last ones before it do. On another graphics part (the folder moved to a new
// computer) they say nothing.
const SPEEDS = () => path.join(DIR(), 'speeds.json')
let speeds = null
let speedsAt = 0
// (A chat is a process of its own, and notes what it measured there.)
const readSpeeds = () => {
  let at = 0
  try { at = fs.statSync(SPEEDS()).mtimeMs } catch { /* none yet */ }
  if (!speeds || at !== speedsAt) { try { speeds = JSON.parse(fs.readFileSync(SPEEDS(), 'utf8')) || {} } catch { speeds = {} } speedsAt = at }
  return speeds
}
const mixed = (was, now) => (!(now > 0) ? was || null : was > 0 ? was * 0.67 + now * 0.33 : now)
export async function noteSpeed(id, { read = null, write = null }) {
  const m = model(id)
  if (!m || !(read > 0 || write > 0)) return
  const { gpu } = await fit()
  const was = readSpeeds()[m.id]
  const same = was && was.gpu === (gpu || null) ? was : null
  const r1 = (n) => (n ? Math.round(n * 10) / 10 : null)
  speeds[m.id] = { read: r1(mixed(same?.read, read)), write: r1(mixed(same?.write, write)), gpu: gpu || null }
  try { ensureDir(DIR()); writeFileAtomic(SPEEDS(), `${JSON.stringify(speeds, null, 2)}\n`) } catch { /* said again after its next answer */ }
}
// { read, write } as measured here, or null.
export function speedOf(id) {
  const s = readSpeeds()[String(id || '').replace(/^bridge:/, '')]
  return s && s.gpu === (fitted?.gpu || null) && (s.read > 0 || s.write > 0) ? { read: s.read || null, write: s.write || null } : null
}
export const loaded = () => !!live(server)
// Up now with this model, reading at least ctx tokens at a time (a request to it starts at once).
export const isUp = (id, ctx = 0) => { const m = model(id); return !!m && !starting && !!live(server) && server.model === m.id && server.ctx >= Math.min(ctx, m.context) }

// ---------- For the coding agents on it (localagents.js, localgate.js) ----------
// How it is here reading exactly ctx tokens at a time: { ok, level, need, why, code }.
export async function fitsAt(id, ctx) {
  const m = model(id)
  const f = await fit()
  if (!m) return { ok: false, code: 'not_downloaded', why: 'No such model' }
  if (!f.runtime.ok) return f.runtime
  return fitNeeds(m, f.machine, { gpu: f.gpu, gpuMB: f.gpuMB, ctx })
}
// How much it's reading at a time as it runs now, or null when it isn't loaded.
export const readsNow = (id) => { const m = model(id); return m && live(server) && server.model === m.id ? server.ctx : null }
// The memory it would take with that against what's free now (shortOf), or null when there's enough,
// or it's loaded already.
export async function shortFor(id, ctx, agent = null) {
  const m = model(id)
  if (!m || isUp(id, ctx)) return null
  const here = await fitsAt(id, ctx)
  // (Another model that's loaded makes way first, and gives its memory back.)
  const back = live(server) && server.need ? server.need : 0
  return here.need ? shortOf(m, here.need, back, agent) : null
}
export const pagesFor = pagesOf
// The model an agent's turn has now (localgate.js says): Bridge AI's own jobs use it while it does,
// rather than put another in its place, which would have to load, and then load the agent's again.
let holder = () => null
export const heldBy = (fn) => { holder = fn }
export const held = () => { const id = holder(); return id && have(id) ? id : null }
// No agent is left: it goes by your own setting again, from now.
export function idleAs() { if (live(server)) { server.idleMs = undefined; if (!server.busy) idleLater(server) } }
// For What Bridge AI Uses and Let go now (letgo.js).
letGo.register('llm', {
  label: 'The local model',
  state: () => (starting ? 'loading' : live(server) ? 'loaded' : null),
  busy: () => !!(live(server) && server.busy),
  pid: () => (live(server) ? server.proc.pid : null),
  model: () => (live(server) ? labelOf(server.model) : starting ? labelOf(starting.model) : null),
  short: () => shortNow(),
  stop: () => stop(),
  rearm: () => { if (live(server) && !server.busy) idleLater(server) },
})

// ---------- What Open Models shows ----------
// How a model fits here, for people: level (good, tight or no), slow (slower than people read), pages (how many it reads at a time),
// takes (GB of memory), room (GB to have free as it starts), words (a second: { low, high,
// measured }, or null when there's nothing to go by until it's answered once). And what it needs, for a
// computer of this one's kind (modelfit.js needsFor): least and well (GB of memory, null for more than
// computers have), card (GB of a graphics card that holds all of it).
function fitShape(mod, check, f) {
  const o = { gpu: f.gpu, gpuMB: f.gpuMB }
  const told = mod.id ? speedOf(mod.id)?.write : null
  const words = told ? { low: wordsOf(told), high: wordsOf(told), measured: true } : f.runtime.ok && check.ok ? inWords(speedRange(mod, f.machine, { ...o, need: check.need })) : null
  return { level: check.ok ? check.level : 'no', slow: check.ok && isSlow(words), code: check.code || null, takes: check.need ? Math.round(check.need * 10) / 10 : null, room: check.need ? roomToStart(check.need) : null, pages: check.ctx ? pagesOf(check.ctx) : null, ...needsFor(mod, f.machine, o, SMALLEST), card: cardFor(mod), words: words ? { measured: false, ...words } : null }
}
const shape = (m) => ({
  id: m.id, label: m.label, by: m.by, license: m.license, out: m.out || null, mb: m.mb, billions: m.billions || null, context: m.context, memGB: needsGB(m), file: m.files?.[0]?.name || null,
  gpu: !!m.gpu, active: m.active, good: m.good || [], agents: m.agents || null, quant: quantOf(m.files?.[0]?.name || ''),
  ...(m.packager ? { packager: m.packager } : {}), ...(m.basedOn ? { basedOn: m.basedOn } : {}), ...(m.repo ? { repo: m.repo, url: hub.repoUrl(m.repo) } : {}), ...(m.gated ? { gated: true } : {}), ...(m.custom ? { custom: true } : {}),
  hosted: m.hosted || m.from || null,
})
// How one is here, for the model picker, which says it in your language (src/components/models/says.js):
// { tight } | { slow } | { words: { low, high, measured } }, or null.
export async function hereFor(id) {
  const m = model(id)
  const f = await fit()
  if (!m || !f.runtime.ok) return null
  const x = fitShape(m, runsHere(f, m.id), f)
  if (x.level === 'tight') return { tight: true }
  if (x.slow) return { slow: true }
  return x.words ? { words: x.words } : null
}
// The catalogue, each with how it fits here: [{ ...shape, ...fitShape, why }]. (Those of it that are
// downloaded are among status's too.) By itself, as it's only asked for when Open Models opens.
export async function others() {
  const f = await fit()
  return { models: catalogue().map((m) => { const check = checkHere(f, m); return { ...shape(m), ...fitShape(m, check, f), why: check.why || null, untried: true } }) }
}
// Hidden (offered: false) where none can run; why says why, for diagnostics. model: the one
// Bridge AI acts on (the chosen one), have and downloading its; using: the one jobs run on now;
// models: each one that runs here (recommended first, then downloaded, then the largest that fit
// down); hidden: those that need more memory or a GPU, and why. computer: this one, in words for the
// top of Open Models.
export async function status() {
  const f = await fit()
  const c = await chosen()
  const u = await inUse()
  const all = allModels()
  const recId = f.recommended?.id || null
  const withFit = (x) => ({ ...shape(x), ...fitShape(x, runsHere(f, x.id), f) })
  const runnable = all
    .filter((x) => runsHere(f, x.id).ok)
    .map((x) => ({ ...withFit(x), have: have(x.id), disk: have(x.id) ? filesOf(x).reduce((n, y) => n + y.bytes, 0) : null, downloading: downloading(x.id), paused: paused(x.id), recommended: recId === x.id, using: u?.id === x.id, chosen: c.id === x.id }))
    .sort((a, b) => {
      // Recommended option always at the very top, then active/downloaded/downloading/custom models,
      // then the largest that fit this machine down to lighter ones, a tight one after the good.
      if (a.recommended !== b.recommended) return Number(b.recommended) - Number(a.recommended)
      const aActive = a.using || a.have || !!a.downloading || !!a.paused || a.custom
      const bActive = b.using || b.have || !!b.downloading || !!b.paused || b.custom
      if (aActive !== bActive) return Number(bActive) - Number(aActive)
      if (a.using !== b.using) return Number(b.using) - Number(a.using)
      if (a.slow !== b.slow) return Number(a.slow) - Number(b.slow)
      if (a.level !== b.level) return a.level === 'good' ? -1 : 1
      return (b.memGB || 0) - (a.memGB || 0) || (a.mb || 0) - (b.mb || 0)
    })
  const hidden = all
    .filter((x) => !runsHere(f, x.id).ok)
    .map((x) => ({ ...withFit(x), why: runsHere(f, x.id).why, have: have(x.id), disk: have(x.id) ? filesOf(x).reduce((n, y) => n + y.bytes, 0) : null }))
  const [free, freeMem] = await Promise.all([freeBytes(DIR()).catch(() => null), freeMemory().catch(() => null)])
  const kind = gpuKind(f.machine, f.gpu)
  return {
    offered: f.ok, why: f.why, detail: f.detail, runtime: f.runtime, id: idOf((u || c).id),
    model: shape(c), have: have(c.id), downloading: downloading(c.id),
    using: u ? shape(u) : null, picked: picked(), recommended: f.recommended,
    models: runnable,
    hidden,
    loaded: loaded(), loadedModel: live(server) ? server.model : null, loadingModel: starting?.model || null, short: shortNow(),
    gpu: f.gpu, onGpu: gpuPath(f.machine, f.gpu), idleMinutes: idleMs() == null ? null : Math.max(1, Math.round(idleMs() / 60_000)),
    machine: { platform: f.machine.platform, arch: f.machine.arch, memGB: f.machine.memGB, glibc: f.machine.glibc, emulated: f.machine.emulated, docker: f.machine.docker },
    computer: {
      memGB: sizeGB(f.machine.memGB), chip: kind === 'apple' ? f.gpu : f.machine.cpu || null, card: kind === 'card' ? f.gpu : null, cardGB: kind === 'card' && f.gpuMB ? sizeGB((f.gpuMB * 1048576) / 1e9) : null, processorOnly: !kind,
      system: f.system, upToGB: f.runtime.ok ? largestGB(f.machine, { gpu: f.gpu, gpuMB: f.gpuMB }) : 0, freeDisk: free, freeMemGB: freeMem,
    },
    hubKey: hub.hasKey(),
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
  const at = paused(c.id)
  if (at) return { code: 'not_downloaded', why: `${c.label}'s download is paused (${at.percent}%)`, model: c.label }
  return d && !d.error ? { code: 'downloading', why: `${c.label} is still downloading (${d.percent}%)` } : { code: 'not_downloaded', why: `${c.label} isn't downloaded yet`, model: c.label }
}
