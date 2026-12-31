// Speech to text for meeting notes, voice notes, dictation and the files you transcribe, with the
// engine you pick: on this computer (a speech model, Parakeet or Whisper, both run by sherpa-onnx
// in a process of its own: asr.js; where sherpa-onnx can't run, Whisper through a whisper.cpp that's
// installed there already, never offered for installing), on the Mac itself (Apple's own transcriber, macOS 26 and later:
// native/bridgespeech, nothing to install), or, for meetings and files, a service you have a key
// for. Picked nothing: a speech model when it's here, else the Mac's own. Only what can run on this
// computer is offered (fit() below). meetings.js sends one spoken stretch at a time: a 16 kHz mono
// WAV of up to about 25 seconds, which every engine here takes as it is; voice.js sends a voice
// note the same way.
//
// Services, by how they're called:
//   OpenAI-style (/audio/transcriptions, one form post): OpenAI, Groq, Mistral, Together, and any
//     other service that speaks it (Custom: its address, key and model).
//   Their own: Deepgram (one post), ElevenLabs (one form post), AssemblyAI (upload, then ask until
//     it's done), Gemini (the audio in a prompt, with the Gemini key you have).
// Not here: Ollama and LM Studio (neither has speech to text), and Wispr Flow (its API is only for
// approved companies, with no way to use your own Wispr Flow sign-in).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import net from 'node:net'
import { spawn, execFile } from 'node:child_process'
import { DATA, ROOT, IS_MAC } from './paths.js'
import { tool } from './fixes.js'
import { providerEnv } from './providers.js'
import { machine, freeBytes, atLeast } from './machine.js'
import * as asr from './asr.js'
import * as memory from './meetmemory.js'
import { placeEn } from '../shared/places.js'
import { catalog } from '../shared/model-catalog.js'
import * as counts from './counts.js'
import * as failures from './failures.js'
import * as aiConsent from './aiconsent.js'
import * as letGo from './letgo.js'
import { rawIn } from '../shared/failures.js'

const env = () => ({ ...process.env, ...providerEnv() })
const fatal = (msg, more) => Object.assign(new Error(msg), { fatal: true }, more)
// What failed, as its cause (failures.js) on the error, for whoever says it to count: the engine's
// own (asr.js), or one of these.
const tagged = (e, failure, more) => Object.assign(e, { failure }, more)
export const causeOf = (e) => e?.failure || (e?.engine ? asr.causeOf(e.kind) : 'fail.speech.other')

// The words in what an engine wrote, without its notes about sound that isn't words: whisper's
// [BLANK_AUDIO], [END], [ Silence ], (keyboard clicking), (upbeat music). Nobody says anything in
// square brackets, so those go wherever they are; a line of nothing but notes goes whole. '' when
// no words are left.
export function spoken(text) {
  const t = String(text || '').replace(/\[[^\]]{0,60}\]/g, ' ').replace(/\((music|silence|inaudible)[^)]*\)/gi, ' ').replace(/\s+/g, ' ').trim()
  return !t || /^(\([^)]{0,60}\)[\s.,!?-]*)+$/.test(t) ? '' : t
}

// ---------- Speech models for this computer ----------
// Each is downloaded once from Hugging Face, at a pinned revision, file by file into the data
// folder's models/<id>, checked against its SHA-256, and run by sherpa-onnx (asr.js): Parakeet as a
// transducer, Whisper as an encoder and a decoder. mb: the download. memGB: the least memory a
// computer needs to run it. languages: what it hears ('auto': about 100, and it tells which).
// BRIDGE_MODELS_URL (tests): where models are downloaded from instead, so a test never downloads
// one; BRIDGE_SPEECH_MODELS (tests): a JSON file of { id: { files } } standing in for the real
// files' names, sizes and checksums, so a test's small fake model passes the check.
const HF = () => process.env.BRIDGE_MODELS_URL || 'https://huggingface.co'
const EU25 = ['bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'it', 'lv', 'lt', 'mt', 'pl', 'pt', 'ro', 'sk', 'sl', 'es', 'sv', 'ru', 'uk']
// Whisper, in the int8 ONNX form the sherpa-onnx project made of OpenAI's models (every one has the
// same tokens file). It hears up to 30 seconds at a time (asr.js cuts what's longer), tells which
// of about 100 languages it hears, and takes no names to listen for.
const TOKENS = { bytes: 816730, sha256: 'b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126' }
const whisper = (id, short, name, repo, rev, [dec, decSha], [enc, encSha], o) => ({
  id, runtime: 'sherpa', whisper: true, short, label: `Whisper ${short.replace(/^\w/, (c) => c.toLowerCase())}`, languages: 'auto', license: 'MIT', by: 'OpenAI', repo, rev,
  mb: Math.round((TOKENS.bytes + dec + enc) / 1e6),
  files: [{ name: `${name}-tokens.txt`, ...TOKENS }, { name: `${name}-decoder.int8.onnx`, bytes: dec, sha256: decSha }, { name: `${name}-encoder.int8.onnx`, bytes: enc, sha256: encSha }],
  ...o,
})
export const MODELS = [
  {
    id: 'parakeet-v3', runtime: 'sherpa', label: 'Parakeet', mb: 670, memGB: 3, languages: EU25, best: true, hotwords: true,
    note: 'Accurate and quick on any computer. English and 24 more European languages, which it tells apart itself.',
    license: 'CC-BY-4.0', by: 'NVIDIA', repo: 'csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8', rev: '2bda32ec70b097a55adaa07d9a7173915b43cc78',
    files: [
      { name: 'tokens.txt', bytes: 93939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
      { name: 'decoder.int8.onnx', bytes: 11845275, sha256: '179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e' },
      { name: 'joiner.int8.onnx', bytes: 6355277, sha256: '3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3' },
      { name: 'encoder.int8.onnx', bytes: 652184281, sha256: 'acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247' },
    ],
  },
  {
    id: 'parakeet-en', runtime: 'sherpa', label: 'Parakeet, English', mb: 663, memGB: 3, languages: ['en'], hotwords: true,
    note: 'The best at tool names and jargon (worktree, Claude Code).',
    license: 'NVIDIA Open Model License', by: 'NVIDIA', repo: 'csukuangfj2/sherpa-onnx-nemo-parakeet-unified-en-0.6b-int8-non-streaming', rev: '8c3a10fb13408c7a7054f6898958bf1c64a8d6c7',
    files: [
      { name: 'tokens.txt', bytes: 8952, sha256: 'dc0b4584ab2e4ddbf888425c076c61b736e7356a015250db7d307e6f1a8188ff' },
      { name: 'decoder.int8.onnx', bytes: 7257753, sha256: 'a5e223392c90e75f8144cdb5eb95af7625db389e39edef2bd1a9c872b3298fe6' },
      { name: 'joiner.int8.onnx', bytes: 1735860, sha256: '869f43f7d24595c55581ad3bf249a935fb8a71389fbdaa7504b9f46f93140f8a' },
      { name: 'encoder.int8.onnx', bytes: 654040552, sha256: '6716910b7a0833997fec7a410494c995d70124001a0e9b66d6370d6aced577e0' },
    ],
  },
  whisper('whisper-turbo', 'Large turbo', 'turbo', 'csukuangfj/sherpa-onnx-whisper-turbo', '2ca6ff69fc878651b770880507669577ac41c2ff', [361080764, '20accd02388482eb3a46bd615631adfdc85e1eb2c7db9ea3f02a40ffe6b81547'], [674716297, 'b02dcdf54f348741e93fe732b67d933c8dcb6735655f710640143081db38878b'], { memGB: 4, note: 'For the languages Parakeet doesn\'t hear. Accurate and still quick.' }),
  whisper('whisper-small', 'Small', 'small', 'csukuangfj/sherpa-onnx-whisper-small', '8f3c18b358db4d1f2fc1eae49d75cd20989e4309', [262226114, 'acad50b5c782696e91b55914cc5ab4f756f1532f76e22aa6fc615f39fb69a8ee'], [112442483, '4cbe7b22fa9026b843b60a68640c747de05bafb1a11b57edc0e66c232d9f33a9'], { memGB: 2, note: 'Light and quick.' }),
  whisper('whisper-base', 'Base', 'base', 'csukuangfj/sherpa-onnx-whisper-base', 'bb53ee204431c90d314c1cc08d28d23e5b7927cc', [130672026, '9759d217388a01b3a4c7c15533201067b48ae819c4daafc8624e64b9409dc02d'], [29120534, '0b8fb1304b6109976038efff5ace81720e00386f3ff6b54ee8c75291ca0a1e11'], { memGB: 2, note: 'The lightest that does the job.' }),
  whisper('whisper-large', 'Large', 'large-v3', 'csukuangfj/sherpa-onnx-whisper-large-v3', '2a6507094dd6020d939d78e3f1834a1d06267fca', [1008265203, 'ebc6bfd88e162a46cb3edee8a7e727e1dcbc65cabecb19e2573695e4d495e1af'], [766671985, 'd531cf17248acc43e8c09b472a0877055e770877857a5332fc1304b36534ec85'], { memGB: 6, note: 'The most accurate Whisper, and the slowest.' }),
]
// The portable default: it runs on every computer Bridge AI does (fit() says where it can't).
export const DEFAULT = 'parakeet-v3'
// Whisper through whisper.cpp, as in 3.22 and before, only on a computer where sherpa-onnx can't
// run (Linux older than glibc 2.32, musl, 32-bit Arm, an addon that won't load) and whisper.cpp is
// installed there already: then a speech model still runs on the computer. Never offered for
// installing. Each is one file in models/, from whisper.cpp's own repository at a pinned revision;
// Silero (VAD) lets whisper.cpp skip what isn't speech inside a stretch.
const WHISPER_CPP = { repo: 'ggerganov/whisper.cpp', rev: '5359861c739e955e79d9a303bcbc70fb988958b1' }
const cpp = (id, file, bytes, sha256, short, o) => ({ id, runtime: 'whisper', whisper: true, file, short, label: `Whisper ${short.replace(/^\w/, (c) => c.toLowerCase())} (whisper.cpp)`, mb: Math.round(bytes / 1e6), ...WHISPER_CPP, files: [{ name: file, bytes, sha256 }], license: 'MIT', by: 'OpenAI', ...o })
export const CPP_MODELS = [
  cpp('large-v3-turbo-q5_0', 'ggml-large-v3-turbo-q5_0.bin', 574041195, '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2', 'Large turbo', { memGB: 2, languages: 'auto', note: 'For the languages Parakeet doesn\'t hear. Accurate and still quick.' }),
  cpp('small.en-q5_1', 'ggml-small.en-q5_1.bin', 190098681, 'bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30', 'Small, English', { memGB: 1, languages: ['en'], note: 'Light and quick.' }),
  cpp('small-q5_1', 'ggml-small-q5_1.bin', 190085487, 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb', 'Small', { memGB: 1, languages: 'auto', note: 'Light and quick.' }),
  cpp('base.en-q5_1', 'ggml-base.en-q5_1.bin', 59721011, '4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f', 'Base, English', { memGB: 1, languages: ['en'], note: 'The lightest that does the job.' }),
  cpp('large-v3-q5_0', 'ggml-large-v3-q5_0.bin', 1081140203, 'd75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1', 'Large', { memGB: 3, languages: 'auto', note: 'The most accurate Whisper, and the slowest.' }),
]
const VAD = { id: 'vad', runtime: 'whisper', label: 'Silero', file: 'ggml-silero-v6.2.0.bin', repo: 'ggml-org/whisper-vad', rev: '9ffd54a1e1ee413ddf265af9913beaf518d1639b', files: [{ name: 'ggml-silero-v6.2.0.bin', bytes: 885098, sha256: '2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987' }] }
// Every speech model Bridge AI knows, for finding one by its id.
const ALL = [...MODELS, ...CPP_MODELS]
// Where sherpa-onnx runs, a whisper.cpp model picked in 3.22 or before is the built-in Whisper
// nearest it, and its download (and Silero's) is offered for removal in Settings, never removed by
// itself. Where whisper.cpp is what runs Whisper, they're used as they are.
const EARLIER = { 'large-v3-turbo-q5_0': 'whisper-turbo', 'large-v3-q5_0': 'whisper-large', 'small-q5_1': 'whisper-small', 'small.en-q5_1': 'whisper-small', 'base.en-q5_1': 'whisper-base' }
const EARLIER_FILES = [...CPP_MODELS.map((m) => m.file), VAD.file]
export const now = (id) => (EARLIER[id] && !cppHere() ? EARLIER[id] : id)
// Telling voices apart in a room (voices.js): 3D-Speaker's ERes2Net speaker model, trained on
// VoxCeleb, in the ONNX form the sherpa-onnx project made. Not speech to text, so not in the list
// above; downloaded the first time you ask Who spoke on a meeting recorded in a room. Of the
// models of that size we tried on the same voices, it kept different people furthest apart (CAM++
// from the same project barely told them apart in this form).
export const VOICE = {
  id: 'voices', runtime: 'sherpa', label: 'ERes2Net', mb: 26, memGB: 2, license: 'Apache-2.0', by: '3D-Speaker (Alibaba)',
  repo: 'csukuangfj/speaker-embedding-models', rev: '0743f301363dec56491a490f6d6cbc9d67f9a3bf',
  files: [{ name: '3dspeaker_speech_eres2net_sv_en_voxceleb_16k.onnx', bytes: 26485263, sha256: 'c59158379255ad66e161679cca6af8d52d51e389e3224ab7d7a7baae295c2db5' }],
}
// The natural voice that reads answers aloud (voicespeak.js), in every language but English: Supertone's Supertonic 3, in the int8
// ONNX form the sherpa-onnx project made, ten voices (five women's, then five men's) in 31
// languages. Not speech to text, so not in the list above; downloaded when you pick it in Settings ›
// Voice & Meetings › Spoken Answers. It reads the words as they're written: of the voices sherpa-onnx runs, the
// others need a dictionary of words (sherpa-onnx 2 no longer has eSpeak NG to sound out the rest),
// and Kokoro and Kitten left out "agents", "minutes" and "PR 42" from an agent's answer; Pocket
// TTS's ONNX form is for non-commercial use only.
// engine: how tts-worker.js runs it. pace: its speed at the pace picked as Normal (Supertonic at 1 is about a
// fifth slower than the Mac's and Windows' own voices at 1×). voices: which each is in the model (sid),
// with a plain name of ours and how it sounds, by its makers' words. Another voice made on the computer
// is one more entry in NATURALS, with its engine in tts-worker.js if that's new.
export const NATURAL = {
  engine: 'supertonic', pace: 1.2,
  voices: [
    { sid: 0, name: 'Clara', about: 'calm' }, { sid: 1, name: 'Lily', about: 'bright' }, { sid: 4, name: 'Emma', about: 'gentle' },
    { sid: 5, name: 'Leo', about: 'lively' }, { sid: 7, name: 'Henry', about: 'polished' }, { sid: 9, name: 'Will', about: 'warm' },
    { sid: 2, name: 'Nora', about: 'clear' }, { sid: 3, name: 'June', about: 'crisp' }, { sid: 6, name: 'James', about: 'deep' }, { sid: 8, name: 'Sam', about: 'soft' },
  ],
  id: 'supertonic-3', runtime: 'sherpa', label: 'Supertonic 3', mb: 145, memGB: 2, license: 'OpenRAIL-M', by: 'Supertone',
  languages: ['en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi'],
  repo: 'csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11', rev: 'cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4',
  files: [
    { name: 'tts.json', bytes: 8253, sha256: '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09' },
    { name: 'unicode_indexer.bin', bytes: 262144, sha256: '8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30' },
    { name: 'voice.bin', bytes: 517168, sha256: '67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8' },
    { name: 'duration_predictor.int8.onnx', bytes: 3700147, sha256: 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db' },
    { name: 'text_encoder.int8.onnx', bytes: 36416150, sha256: 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff' },
    { name: 'vocoder.int8.onnx', bytes: 25991073, sha256: 'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152' },
    { name: 'vector_estimator.int8.onnx', bytes: 78400833, sha256: '20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd' },
  ],
}
// The natural voice for English: Gradium's Phonon, 31 million weights, which sounds like a person talking and
// gives its sound as it's made, a twelfth of a second at a time, so the first of it is heard at once. English
// only: Supertonic reads the other languages. It runs as WebAssembly (the npm package phonon-tts) in the voice's
// own process, so there's no program to sign, notarize or be stopped by a virus scanner, and it's the same on
// every computer; its makers' own program has no way to give the sound before the end, and wants macOS 15,
// glibc 2.35 or a processor with AVX2.
// FIRST_VOICE: the one it reads with till another is picked. Changing the default is changing this name.
// Its voices are files of their own (a repository beside the model's), 0.26 MB each, and come with it. BEST: the
// short list in Settings; the rest are under More voices.
export const FIRST_VOICE = 'micah'
const BEST = ['micah', 'easton', 'everly', 'zoey', 'maeve', 'imogen']
const PHONON_VOICES = [ // name, its file there, its SHA-256, British
  ['zoey', 'NbpkqMVS3CJeq2j8', '97c7f8c253413574406ab80dd23f49c3ebb2517163b00a9bf86b9c4cf43e7e23'],
  ['juniper', 'NIWIOv5vTi5eRMj8', '444378eb06b7c492b86e8fc7d13e4db1a3c0cf3e68891a960bf6f0a41a13ef35'],
  ['everly', 'vjFyp2BcCyTlUmYb', '958ea94da14f46dd48c7f64adac11ed2ad2aa45f7ccd165dfebab5272664402e'],
  ['harper', '4SZHfMpw-p46Ywgs', '6b3da6e2d796a20c51af892c482bd6509fb88267a221aff83c870843dee2a123'],
  ['hadley', 'bXwrkHhURL1VFJdG', 'a879938aa9a2df0a8220bdadef88137929f71e887bd91e7db205bd5fa11661d2'],
  ['delia', 'nGzMHMPAWGaJFHOo', 'a0c3dcb91b2247eca56536be9ae8e8becc1c807b1136c5fe101552d6a155b24a'],
  ['marlowe', 'Bla6SbVMczYnOhfK', 'f739e8c4c76ee7f92e7c94a82002748c8cd22e99582ac49f7b9b94cd63786e18'],
  ['brooklyn', 'D6COLz20Hw7uh3UK', 'b7bf782fc1bc8b4f6200becee34d2b40f97a11bdcea0d0385e0880a3d70fda8f'],
  ['easton', 'LMDIYE0Oa377Qh6Z', '45c582673cb20edb04ddcca2b5a8865ddfb0a82599efadb269021e87d20fbdd4'],
  ['micah', '40QrMVgAxFiUnP9f', '0de1098d1051686a138d068e83ff09deb5053328bc74ec9541a1fdb90bfc24da'],
  ['trevor', '0zLApsZfVLLNaEGl', 'dc1341c8937af5534e6bbcc5c0fc5e7c10312229b59061228074f93683fe2261'],
  ['russell', '_6Aslh2DxfmnRLmP', 'beae9e4030efce0a935fcb0f807dc0784d598bcaa87ad4aacb047436b1eaa411'],
  ['preston', 'qIxlZ7Ei8KvWlyQH', '6e04b84d3ae8751b22bca0a4f63936f9cb648f4f2182b2d0788071ea1c0b68a1'],
  ['miles', 'd9XCyhjo4JhkHF1d', 'eab20e4f159b48cfbc01b1885804e24f681f80e7a64f909182763a4e3361bee8'],
  ['sterling', '6MFfc37kq0sBjBjy', '0447c106505097813fd0101518973934e288341b187adbfb2d0bf9b4c9a0c02e'],
  ['maeve', '6PWnV0Nq4wu7RVBT', '56494ee67d533ad227ff0dfd0b1c13ff5aa91f1ad6e596e66c2986ba3005e844', true],
  ['freya', 'GgfEkEJtxZR7gnpy', 'eb3cd47418349e618408c16bea7153988b3ad04b41a6033039dd474a9a4dcd23', true],
  ['pippa', 'uem82D50GRv2Dwma', 'd41a8f01d6e33450f1ce062d332914da10beee99e585dab531750706f187c48a', true],
  ['imogen', 'gDT1nz7Ie36ZhL-C', '1980ab3c35fa98a25b5f3b5e643fd852e14ca8a12a4a26b06aaf1abf2a8c68b1', true],
  ['lottie', 'm9MxpY6IUGXtWp76', 'a906ebf17e43fded12b3d6bd077abb2df33bc86eff51c1beeb82e5d416527db3', true],
  ['bryony', 'gfP44RlHwr2kEwk7', 'bcc207a73b7885e45b49ab633d3377a10158292e3a7cef9cd6764ad107f1cb9b', true],
  ['tilly', '4rdlkbxRv4m3UQTW', '1825368996affd46d115dc77a8e3b0b07dbc375e86109f8e3db44897d842c079', true],
  ['alfie', 'X6NceqF285Gr04gb', '4de75497fff3030168e8aa6dca23ffeb332b1bc8c25d0bf3507ceadac953ae9c', true],
  ['hugh', 'YyKcxPG7iIgS3jsK', '3169d74b47a54d1eb15e4c243f56393abe9fe90c7e1c308ecf96ee67618b152a', true],
  ['edwin', 'zUCxzrOrugTSis03', 'ff1d0735b8b45710462b1d1f846da040f970c6eb62c7c2f36dbfb8e5bde74f1e', true],
  ['spencer', 'JOW0vchyswkQUMDS', 'cc9ac1107b0ffce282374a19beb7bfa95847724e6b7afbac991b4ae4277d5e6d', true],
  ['toby', 'dME3IWyZBvmh1n1q', '09ab315c7f4b72b4d71e66cb756184cedfb1f14d222d096e115bf95bfe7b29dc', true],
  ['teddy', 'Zn7g6NxLqXlJb7Qi', 'baea0ea9506f3237a5ebfc61afb7c72dbd189c5603b199ef42fbb00dbda379e0', true],
  ['reuben', 'CF0NgaMwHMMrHZn0', 'dc537478eaadc1a5257fcda2e3501ab81e14c111a5d95a5838f350db2afd0f1a', true],
]
const theBest = [...new Set([FIRST_VOICE, ...BEST])].slice(0, BEST.length)
const inOrder = [...theBest.map((n) => PHONON_VOICES.find((v) => v[0] === n)), ...PHONON_VOICES.filter((v) => !theBest.includes(v[0]))]
// human: it reads ahead of a device's own Premium voice, once it's here and unless one was picked (src/voice/speak.js).
export const PHONON = {
  engine: 'phonon', pace: 1, human: true,
  voices: inOrder.map(([id, , , british]) => ({ sid: id, name: id.replace(/^\w/, (c) => c.toUpperCase()), about: british ? 'british' : 'american', best: theBest.includes(id) })),
  id: 'phonon', runtime: 'wasm', label: 'Phonon', mb: 72, memGB: 4, license: 'Apache-2.0', by: 'Gradium', languages: ['en'],
  repo: 'gradium/phonon-31m-en', rev: 'a924866d9e6e2ad91fc3c797d3ef28587f021026',
  files: [
    { name: 'config.json', bytes: 4634, sha256: 'b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85' },
    { name: 'tokenizer.json', bytes: 277967, sha256: '691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936' },
    { name: 'model.q8.gguf', bytes: 64512352, sha256: 'a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae' },
    ...inOrder.map(([id, file, sha256]) => ({ name: `${id}.safetensors`, bytes: 256136, sha256, repo: 'gradium/phonon-voices', rev: '6eb682034a8b7ddf8b0cc14664975b93f1bcb403', at: `voices/${file}.safetensors` })),
  ],
}
// Every voice made on the computer. The first that speaks the app's language is the one it reads with till
// another is picked (voicespeak.js naturalFor).
export const NATURALS = [PHONON, NATURAL]
const standIns = (() => { try { return JSON.parse(fs.readFileSync(process.env.BRIDGE_SPEECH_MODELS, 'utf8')) } catch { return {} } })()
export const filesOf = (m) => standIns[m.id]?.files || m.files
const DIR = () => path.join(DATA, 'models')
// Where a model lives: its files in models/<id>/; whisper.cpp's one file in models/.
export const dirOf = (m) => (m.runtime === 'whisper' ? DIR() : path.join(DIR(), m.id))
const fileOf = (m) => path.join(DIR(), m.file)
const has = (f) => size(f) > 0
// What each of a model's files is to sherpa-onnx (asr-worker.js), by its name: { encoder, decoder,
// joiner, tokens }.
export const rolesOf = (m) => Object.fromEntries(filesOf(m).map((f) => [/tokens/.test(f.name) ? 'tokens' : /encoder/.test(f.name) ? 'encoder' : /decoder/.test(f.name) ? 'decoder' : /joiner/.test(f.name) ? 'joiner' : f.name.split('.')[0], f.name]))
// What asr.js is given to run a model: Whisper with the language spoken ('' when it's to tell), and
// each file's size, which the engine checks before it loads them.
const sizesOf = (m) => { const roles = rolesOf(m); return Object.fromEntries(Object.entries(roles).map(([role, name]) => [role, filesOf(m).find((f) => f.name === name)?.bytes || 0])) }
export const specOf = (m, { language = null } = {}) => {
  const lang = m.whisper && language && language !== 'auto' ? String(language).toLowerCase().split('-')[0] : ''
  return { key: m.whisper ? `${m.id}:${lang || 'auto'}` : m.id, id: m.id, dir: dirOf(m), files: rolesOf(m), sizes: sizesOf(m), hotwords: !!m.hotwords, ...(m.whisper ? { whisper: { language: lang } } : {}) }
}
const urlOf = (m, f) => (process.env.BRIDGE_MODELS_URL ? `${HF()}/${m.id}/${f.name}` : `${HF()}/${f.repo || m.repo}/resolve/${f.rev || m.rev}/${f.at || f.name}`)
const size = (f) => { try { return fs.statSync(f).size } catch { return -1 } }
// Downloaded: every file there at its full size (each was checked against its SHA-256 before it
// got its name).
export const have = (m) => filesOf(m).every((f) => { const n = size(path.join(dirOf(m), f.name)); return f.bytes ? n === f.bytes : n > 0 })
// Some of its files there, but not all of them whole: downloaded once, and since cut short or lost
// (a disk that filled up, a cleaner, a copy from another computer), or set aside as damaged.
const setAside = new Set() // ids of models whose damaged files were set aside (engineFailed), until downloaded again
export const partly = (m) => !have(m) && (setAside.has(m.id) || filesOf(m).some((f) => size(path.join(dirOf(m), f.name)) > 0))

// The files of a model the engine couldn't load, checked again against their SHA-256: the names of
// those that aren't right (cut short, damaged, gone). Files checked and found right aren't hashed
// again until they change.
const checkedOk = new Map() // file -> its size and time, as it was when it was found right
async function damaged(m) {
  const bad = []
  for (const f of filesOf(m)) {
    const file = path.join(dirOf(m), f.name)
    let st = null
    try { st = await fs.promises.stat(file) } catch { /* gone */ }
    if (!st || st.size <= 0 || (f.bytes && st.size !== f.bytes)) { bad.push(f.name); continue }
    const stamp = `${st.size}:${st.mtimeMs}`
    if (!f.sha256 || checkedOk.get(file) === stamp) continue
    if ((await hashOf(file)).digest('hex') === f.sha256) checkedOk.set(file, stamp)
    else bad.push(f.name)
  }
  return bad
}
// Those taken out, so its download is asked for again: their names (voicespeak.js too).
export async function setAsideDamaged(m) {
  const bad = await damaged(m)
  for (const name of bad) await fs.promises.rm(path.join(dirOf(m), name), { force: true }).catch(() => {})
  if (bad.length) setAside.add(m.id)
  return bad
}
// The engine couldn't run this model, in what's said to you. Its files (it couldn't load them, or it
// stopped as it loaded them): checked, and any that aren't right are set aside, so the next voice
// note or dictation asks for the download again (needs: 'model'), and this one says so. Else what
// the engine said (asr.js). Logged either way.
async function engineFailed(e, m) {
  if (!e?.engine) return e
  if (e.kind === 'model' || e.kind === 'load' || e.loading) {
    const bad = await setAsideDamaged(m).catch(() => [])
    if (bad.length) {
      if (fitted) fitted.at = 0
      // Put right in the background: only what was set aside comes again (the rest is kept).
      try { fetchModel(m.id) } catch { /* said when it's asked for */ }
      console.error(`Speech to text: ${m.label} couldn't be loaded (${e.detail || e.message}); ${bad.join(', ')} ${bad.length === 1 ? 'wasn\'t' : 'weren\'t'} as downloaded, so ${bad.length === 1 ? 'it was' : 'they were'} set aside for downloading again`)
      return Object.assign(fatal(`${m.label}'s files are incomplete or damaged, so they were set aside${downloading(m.id) && !downloading(m.id).error ? ' and are downloading again' : ''}. Download it again to fix it.`), { engine: true, kind: 'model', needs: 'model', model: m.id })
    }
    if (e.kind === 'model') return Object.assign(fatal(`${m.label}'s files are incomplete. Download it again to fix it.`), { engine: true, kind: 'model', needs: 'model', model: m.id })
    if (e.kind === 'load') {
      console.error(`Speech to text: ${m.label} couldn't be loaded, its files as downloaded: ${e.detail || e.message}`)
      return Object.assign(new Error(`The speech engine couldn't load ${m.label}. Download it again in ${placeEn('voice')}, or pick another speech model there.`), { engine: true, kind: 'load', detail: e.detail || e.message, failure: 'fail.speech.modelLoad' })
    }
  }
  return e
}

// The downloads of earlier Whisper models (EARLIER_FILES), which nothing uses now: { files, mb }.
// Where whisper.cpp runs Whisper, they're in use: none.
export async function earlier() {
  if (cppHere()) return { files: 0, mb: 0 }
  const found = (await Promise.all(EARLIER_FILES.map(async (f) => { try { return { f, n: (await fs.promises.stat(path.join(DIR(), f))).size } } catch { return null } }))).filter(Boolean)
  return { files: found.length, mb: Math.round(found.reduce((n, x) => n + x.n, 0) / 1e6) }
}
export async function removeEarlier() {
  for (const f of EARLIER_FILES) for (const x of [f, `${f}.part`]) await fs.promises.rm(path.join(DIR(), x), { force: true })
  return earlier()
}

// ---------- What this computer can run ----------
// sherpa-onnx's Node addon comes built for these (npm packages sherpa-onnx-<os>-<arch>). On Linux
// it needs glibc: 2.32 or later for x64 (built on a current Ubuntu), 2.17 for arm64 (manylinux).
// Windows on Arm runs the x64 app, and with it the x64 addon, under emulation. On a Mac the addon
// says macOS 14 (Apple Silicon, as Bridge AI) and 15 (Intel): whether it loads on an Intel Mac with
// macOS 14 is what trying it (asr.probe) finds out.
const SHERPA = { 'darwin-arm64': {}, 'darwin-x64': {}, 'win32-x64': {}, 'win32-ia32': {}, 'win32-arm64': {}, 'linux-x64': { glibc: '2.32' }, 'linux-arm64': { glibc: '2.17' } }
// What runs where, for this computer (m: machine()), as { ok, why }. Pure, so tests can ask it
// about any computer. probe: whether the addon loaded here ({ ok, error }), once it's been tried;
// whisperHere: whether whisper.cpp's programs are on this computer (only asked where sherpa-onnx
// can't run).
export function fitRuntime(runtime, m, { probe = null, whisperHere = false } = {}) {
  if (runtime === 'whisper') {
    if (fitRuntime('sherpa', m, { probe }).ok) return { ok: false, why: 'Whisper runs in Bridge AI\'s own engine here' }
    return whisperHere ? { ok: true, why: null } : { ok: false, why: fitRuntime('sherpa', m, { probe }).why }
  }
  if (runtime !== 'sherpa') return { ok: false, why: 'Unknown speech engine' }
  const want = SHERPA[`${m.platform}-${m.arch}`]
  if (!want) return { ok: false, why: `sherpa-onnx has no build for ${m.platform} on ${m.arch}` }
  if (want.glibc && !m.glibc) return { ok: false, why: 'sherpa-onnx needs a Linux with glibc (this one uses another C library)' }
  if (want.glibc && !atLeast(m.glibc, want.glibc)) return { ok: false, why: `sherpa-onnx needs glibc ${want.glibc} or later (Ubuntu 22.04, Debian 12 or newer); this Linux has ${m.glibc}` }
  if (probe && !probe.ok) return { ok: false, why: `sherpa-onnx doesn't load on this computer (${asr.addonWhy(probe.error)})` }
  return { ok: true, why: null }
}
export function fitModel(model, m, o = {}) {
  const r = fitRuntime(model.runtime, m, o)
  if (!r.ok) return r
  if (model.memGB && m.memGB && m.memGB < model.memGB) return { ok: false, why: `${model.label} needs ${model.memGB} GB of memory; this computer has ${m.memGB} GB` }
  return r
}

let fitted = null // { at, m, probe, sherpa: { ok, why }, whisperHere, models: Map(id -> { ok, why }) }
// What's offered here, worked out again at most every 10 seconds (whisper.cpp may have just been
// installed, where it's used). The addon is tried once, in a process of its own, unless the rules
// already say no; whisper.cpp is looked for only where sherpa-onnx can't run.
export async function fit() {
  if (fitted && Date.now() - fitted.at < 10_000) return fitted
  const m = await machine()
  const probe = fitRuntime('sherpa', m).ok ? await asr.probe() : null
  const sherpa = fitRuntime('sherpa', m, { probe })
  const whisperHere = !sherpa.ok && (await Promise.all([tool('whisper-server'), tool('whisper-cli')])).some(Boolean)
  const models = new Map(ALL.map((x) => [x.id, fitModel(x, m, { probe, whisperHere })]))
  fitted = { at: Date.now(), m, probe, sherpa, whisperHere, models }
  return fitted
}
const shown = (id) => (!fitted ? !CPP_MODELS.some((x) => x.id === id) : !!fitted.models.get(id)?.ok)
// whisper.cpp is what runs speech models here (sherpa-onnx can't, and whisper.cpp is installed).
const cppHere = () => !!fitted?.whisperHere
export const offered = () => ALL.filter((x) => shown(x.id))
// Parakeet; where it can't run (too little memory), the lightest built-in Whisper that can; where
// sherpa-onnx can't run at all, whisper.cpp's Large turbo when whisper.cpp is here.
const portable = () => offered().find((x) => x.id === DEFAULT) || [...offered()].reverse().find((x) => x.whisper && x.runtime === 'sherpa' && x.id !== 'whisper-large') || offered().find((x) => x.runtime === 'whisper') || MODELS[0]
// Ready to turn speech into text: downloaded, and it runs here.
const runnable = (m) => have(m) && shown(m.id)
// Why a model can't run here, in words; null when it can.
export const whyNot = (id) => (shown(id) ? null : fitted.models.get(id)?.why || 'That model can\'t run on this computer')
// The same, said to you (a dictation, a voice note, the mic's setup): for sherpa-onnx's library that
// doesn't load here, what was missing in a few words (asr.js), not what the loader said.
const plainWhy = (id) => {
  if (shown(id)) return null
  const m = modelById(id)
  if (m?.runtime === 'sherpa' && fitted?.probe && !fitted.probe.ok && !fitted.whisperHere) return asr.cantRunHere(fitted.probe.error)
  return whyNot(id)
}

// The model picked (Settings › Voice & Meetings › Speech to Text, or an older pick in its Meetings tab), when it can run
// here; else one already here that can run, Parakeet first; else the portable default. A Whisper
// model of 3.22 or before is the built-in one nearest it, where that runs.
const pickedId = (cfg) => now(cfg?.meetings?.localModel || cfg?.speech?.model || '') || null
export const modelById = (id) => ALL.find((m) => m.id === now(id)) || null
export function localModel(cfg) {
  const picked = ALL.find((m) => m.id === pickedId(cfg))
  if (picked && shown(picked.id)) return picked
  if (picked) return portable()
  return offered().find(runnable) || portable()
}
// A pick that can't run on this computer (a config copied from another one): what's used instead
// and why, so Settings says so. { from, to, why } or null; to null where no speech model runs here.
export function fellBack(cfg) {
  const picked = ALL.find((m) => m.id === pickedId(cfg))
  if (!picked || shown(picked.id)) return null
  const to = portable()
  const none = !shown(to.id)
  return { from: picked.id, fromLabel: picked.label, to: none ? null : to.id, toLabel: none ? null : to.label, why: fitted.models.get(picked.id)?.why || null }
}

// ---------- Downloads ----------
// Resumable: a file's .part is kept when a download stops, and the next one asks for the rest. Each
// file is checked against its SHA-256 before it gets its name; one that doesn't match is thrown away.
const downloads = new Map() // model id -> { got, total, error, stop }
// Why a model didn't download, in words (voice.js too): no connection says so, like Node.js's.
export const downloadError = (e, url) => {
  const host = (() => { try { return new URL(url).host } catch { return 'the download' } })()
  return e?.name === 'TimeoutError' ? 'The download took too long. Try again.'
    // The disk filled up while it came: what came is kept for next time.
    : e?.code === 'ENOSPC' ? 'The disk filled up before the download was done. Make some room and try again.'
    // The connection dropped part way ("terminated", a socket closed): what came is kept for next time.
    : /^terminated$|other side closed|UND_ERR_SOCKET|ECONNRESET.*body/.test(`${e?.message} ${e?.cause?.code || ''}`) ? 'The download was cut short; try again'
    : /fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN/.test(`${e?.message} ${e?.cause?.code || ''}`) ? `Can't reach ${host}. Check your internet connection and try again.`
      : e?.status === 404 ? `${host} doesn't have that download any more. Update Bridge AI, or try again later.`
        : e?.status ? `${host} didn't send it. Try again in a minute.`
          : /EACCES|EPERM|EROFS/.test(`${e?.code} ${e?.message}`) ? 'Bridge AI couldn\'t write where its models go. Check it may use its data folder, and try again.'
            : e?.message && !rawIn(e.message) ? e.message : 'The download didn\'t work. Try again.'
}
const hashOf = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256')
  fs.createReadStream(file).on('data', (b) => h.update(b)).on('end', () => resolve(h)).on('error', reject)
})
async function fetchFile(m, f, d) {
  const dest = path.join(dirOf(m), f.name)
  if (f.bytes ? size(dest) === f.bytes : size(dest) > 0) { d.got += f.bytes || 0; return }
  const tmp = `${dest}.part`
  // (Written as the file it is, never through a link put where it goes: one there is taken away, a
  // new part made only where nothing is, and the rest added only to the file itself.)
  try { if (!fs.lstatSync(tmp).isFile()) fs.rmSync(tmp, { force: true }) } catch { /* none yet */ }
  let at = Math.max(0, size(tmp))
  if (f.bytes && at > f.bytes) { fs.rmSync(tmp, { force: true }); at = 0 }
  // What's there already counts, and goes into the checksum first.
  let h = at ? await hashOf(tmp) : crypto.createHash('sha256')
  d.got += at
  if (!f.bytes || at < f.bytes) {
    const res = await fetch(urlOf(m, f), { headers: at ? { Range: `bytes=${at}-` } : {}, signal: AbortSignal.any([d.stop.signal, AbortSignal.timeout(60 * 60 * 1000)]) })
    if (!res.ok || !res.body) throw Object.assign(new Error('The download didn\'t come'), { status: res.status })
    // Asked for the rest but sent the whole file: that file starts again.
    if (at && res.status !== 206) { d.got -= at; at = 0; h = crypto.createHash('sha256') }
    if (!at) fs.rmSync(tmp, { force: true })
    const out = fs.createWriteStream(tmp, { flags: at ? fs.constants.O_WRONLY | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW || 0) : 'wx' })
    // (Opened first: one refused, as through a link, is said as the download's error.)
    let failed = null
    out.on('error', (e) => { failed ||= e })
    await new Promise((resolve) => { out.once('open', resolve); out.once('error', resolve) })
    try {
      for await (const chunk of res.body) {
        if (failed) throw failed
        d.got += chunk.length
        h.update(chunk)
        // (Waited for to take more, or to fail: whichever comes, both listeners go, so none pile up.)
        if (!out.write(chunk)) await new Promise((r) => { const go = () => { out.off('drain', go); out.off('error', go); r() }; out.once('drain', go); out.once('error', go) })
      }
      if (failed) throw failed
    } finally { await new Promise((resolve) => { if (out.destroyed || failed) resolve(); else out.end(resolve) }) }
    if (f.bytes && size(tmp) !== f.bytes) throw new Error('The download was cut short; try again')
  }
  if (f.sha256 && h.digest('hex') !== f.sha256) {
    fs.rmSync(tmp, { force: true })
    throw new Error(`The download of ${f.name} didn't match its checksum, so it was thrown away. Try again.`)
  }
  fs.renameSync(tmp, dest)
}
export function fetchModel(id) {
  const m = [VOICE, ...NATURALS, ...(cppHere() ? [VAD] : [])].find((x) => x.id === id) || modelById(id)
  if (!m) throw new Error('No such model')
  if (have(m) || (downloads.has(m.id) && !downloads.get(m.id).error)) return
  if (fitted && ALL.includes(m) && !shown(m.id)) throw new Error(fitted.models.get(m.id)?.why || 'That model can\'t run on this computer')
  const files = filesOf(m)
  const d = { got: 0, total: files.reduce((n, f) => n + (f.bytes || 0), 0), error: null, stop: new AbortController() }
  downloads.set(m.id, d)
  d.done = (async () => {
    let url = urlOf(m, files[0])
    try {
      fs.mkdirSync(dirOf(m), { recursive: true })
      // Room for it first: what's still to come, and a little over.
      const left = files.reduce((n, f) => (size(path.join(dirOf(m), f.name)) === f.bytes ? n : n + Math.max(0, (f.bytes || 0) - Math.max(0, size(path.join(dirOf(m), `${f.name}.part`))))), 0)
      const free = await freeBytes(DIR())
      if (free != null && free < left + 100e6) throw new Error(`Not enough free space: ${m.label} needs ${Math.ceil((left + 100e6) / 1e6)} MB, and there's ${Math.floor(free / 1e6)} MB free.`)
      for (const f of files) { url = urlOf(m, f); await fetchFile(m, f, d) }
      downloads.delete(m.id)
      setAside.delete(m.id)
      if (fitted) fitted.at = 0
    } catch (e) {
      if (d.stop.signal.aborted) { if (downloads.get(m.id) === d) downloads.delete(m.id) } else {
        d.error = downloadError(e, url)
        d.cause = failures.failed(/Can't reach|took too long|cut short/.test(d.error) ? 'fail.speech.network' : 'fail.speech.download', [`${m.label}: ${d.error}`, e])
      }
    }
  })()
}
// Stops its download first, if one is going (Windows won't delete a file still being written).
export async function removeModel(id) {
  const m = [VOICE, ...NATURALS].find((x) => x.id === id) || modelById(id)
  if (!m) throw new Error('No such model')
  const d = downloads.get(m.id)
  if (d) { d.stop.abort(); await d.done }
  downloads.delete(m.id)
  if (m.runtime === 'whisper') {
    if (server?.model === fileOf(m)) stopServer()
    for (const f of [fileOf(m), `${fileOf(m)}.part`]) await fs.promises.rm(f, { force: true })
    return
  }
  asr.stop(m.id)
  await fs.promises.rm(dirOf(m), { recursive: true, force: true })
}
// A download going (or stopped by a problem): { percent, error }, or null.
export const downloading = (id) => { const d = downloads.get(id); return d ? { percent: d.total ? Math.min(100, Math.floor((d.got / d.total) * 100)) : 0, error: d.error, ...(d.error && d.cause ? { cause: d.cause } : {}) } : null }
const progress = downloading
// Once a download going now has ended, either way.
export const downloaded = (id) => downloads.get(id)?.done || Promise.resolve()

// ---------- whisper.cpp, where it's what runs Whisper ----------
// Its server keeps the model loaded while it's used (half a gigabyte or more), let go a while after
// the last stretch (letgo.js); without the server (an older whisper.cpp), its command line, loading
// the model each time.
let server = null // { proc, port, model, ready, last, loading, busy, idle }
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer()
  s.once('error', reject)
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) })
})
function stopServer() { if (server) { clearTimeout(server.idle); try { server.proc.kill() } catch { /* gone */ } server = null } }
process.on('exit', stopServer)
// Unused for a while from now: its memory goes back. Asked to let go while it worked: now.
function idleLater(me) {
  clearTimeout(me.idle)
  if (letGo.doneNow('whisper')) { if (server === me) { stopServer(); letGo.idle('whisper', 'after') } return }
  const wait = letGo.ms()
  if (wait == null) return
  me.idle = setTimeout(() => { if (server !== me || me.busy) return; if (letGo.needed('whisper')) { idleLater(me); return } stopServer(); letGo.idle('whisper') }, wait)
  me.idle.unref?.()
}
letGo.register('whisper', {
  label: 'Speech to text (whisper.cpp)',
  state: () => (!server || server.proc.exitCode !== null ? null : server.loading ? 'loading' : 'loaded'),
  busy: () => !!server?.busy,
  pid: () => (server && server.proc.exitCode === null ? server.proc.pid : null),
  stop: () => stopServer(),
  rearm: () => { if (server && !server.busy) idleLater(server) },
})
async function whisperServer(model) {
  if (server && server.model === model && server.proc.exitCode === null) { server.last = Date.now(); await server.ready; return server }
  stopServer()
  const bin = await tool('whisper-server')
  if (!bin) return null
  const port = await freePort()
  const vad = path.join(DIR(), VAD.file)
  const args = ['-m', model, '--host', '127.0.0.1', '--port', String(port), '-t', String(asr.threads()), ...(has(vad) ? ['--vad', '-vm', vad] : [])]
  const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let errText = ''
  proc.stderr.on('data', (b) => { errText = (errText + b).slice(-2000) })
  proc.on('error', () => {})
  const me = { proc, port, model, last: Date.now(), loading: true, busy: 0 }
  proc.on('exit', () => { clearTimeout(me.idle); if (server === me) server = null; if (me.loading) { me.loading = false; letGo.changed() } })
  me.ready = (async () => {
    const end = Date.now() + 90_000
    while (Date.now() < end) {
      if (proc.exitCode !== null) throw tagged(new Error('whisper.cpp stopped as it started. Try again; if it keeps happening, report it.'), 'fail.speech.engine', { detail: `whisper-server stopped (${proc.exitCode}): ${errText.trim().split('\n').pop() || ''}` })
      try { const r = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) }); if (r.status < 500) return } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 300))
    }
    throw tagged(new Error('whisper.cpp took too long to start. Try again.'), 'fail.speech.slow')
  })()
  server = me
  letGo.changed()
  try { await me.ready } catch (e) { if (server === me) stopServer(); throw e } finally { me.loading = false; letGo.changed() }
  return me
}
async function viaWhisperCpp(m, wav, { language, prompt }) {
  const file = fileOf(m)
  if (!has(path.join(DIR(), VAD.file))) fetchModel('vad')
  const lang = m.file.includes('.en') ? 'en' : language && language !== 'auto' ? String(language).split('-')[0] : 'auto'
  const srv = await whisperServer(file).catch((e) => { throw Object.assign(fatal(e.message), { failure: causeOf(e), detail: e.detail }) })
  if (srv) {
    srv.busy++
    clearTimeout(srv.idle)
    try {
      const form = new FormData()
      form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav')
      form.append('response_format', 'json')
      form.append('temperature', '0')
      form.append('language', lang)
      if (prompt) form.append('prompt', prompt.slice(0, 600))
      const r = await fetch(`http://127.0.0.1:${srv.port}/inference`, { method: 'POST', body: form, signal: AbortSignal.timeout(120_000) })
      srv.last = Date.now()
      const j = await r.json().catch(() => ({}))
      if (!r.ok || j.error) throw tagged(new Error('whisper.cpp couldn\'t turn this into text. Try again; if it keeps happening, report it.'), 'fail.speech.engine', { detail: `whisper-server: ${j.error || r.status}` })
      return { text: j.text || '', engine: `whisper.cpp ${m.short}` }
    } finally { srv.busy--; if (!srv.busy) idleLater(srv) }
  }
  const cli = await tool('whisper-cli')
  if (!cli) throw fatal(`${m.label} needs whisper.cpp, which isn't on this computer any more.`)
  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'bridge-speech-'))
  try {
    await fs.promises.writeFile(path.join(tmp, 'in.wav'), wav)
    const out = await run(cli, ['-m', file, '-f', path.join(tmp, 'in.wav'), '-nt', '-np', '-l', lang, '-t', String(asr.threads()), ...(prompt ? ['--prompt', prompt.slice(0, 600)] : [])])
      .catch((e) => { throw tagged(new Error('whisper.cpp couldn\'t turn this into text. Try again; if it keeps happening, report it.'), 'fail.speech.engine', { detail: e.message }) })
    return { text: out, engine: `whisper.cpp ${m.short}` }
  } finally { await fs.promises.rm(tmp, { recursive: true, force: true }) }
}

const run = (bin, args, timeout = 120000) => new Promise((resolve, reject) => {
  execFile(bin, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).slice(-300))) : resolve(stdout)))
})

// The PCM in a 16 kHz mono 16-bit WAV (what meetings.js and voice.js send), copied so it can go to
// another process on its own.
export function pcmOf(wav) {
  const b = Buffer.from(wav)
  let at = 12
  while (at + 8 <= b.length) {
    const id = b.toString('ascii', at, at + 4)
    const n = b.readUInt32LE(at + 4)
    if (id === 'data') { const end = Math.min(b.length, at + 8 + n); const out = new Int16Array(Math.floor((end - at - 8) / 2)); for (let i = 0; i < out.length; i++) out[i] = b.readInt16LE(at + 8 + i * 2); return out }
    at += 8 + n + (n % 2)
  }
  throw new Error('Not a WAV recording')
}

// Names to listen for, for an engine that takes them as words rather than a prompt (Parakeet): the
// ones given (a meeting's people, your vocabulary), and meeting memory's. Not an email address, a
// path or a sentence.
const wordsOf = (words) => [...new Set([...(words || []), ...memory.hint(400).split(',')].map((w) => String(w).trim().replace(/[.,;:!?]+$/, '')).filter((w) => w.length >= 2 && w.length <= 40 && !/[@/\\]/.test(w) && w.split(' ').length <= 4))].slice(0, 80)

// language: what's spoken, for Whisper (it tells by itself without one); words: names to listen
// for (Parakeet); prompt: whisper.cpp's hint. lang in the answer: the language Whisper heard.
async function local(wav, o) {
  const { cfg, language, words, model } = o
  await fit()
  const m = model || localModel(cfg)
  if (!have(m)) { if (o.fetch !== false) fetchModel(m.id); throw fatal(`The speech model (${m.label}, ${m.mb} MB) is still downloading. The missed parts can be transcribed again once it's here.`, { needs: 'model', model: m.id }) }
  if (!shown(m.id)) throw fatal(plainWhy(m.id) || `${m.label} can't run on this computer`)
  if (m.runtime === 'whisper') return viaWhisperCpp(m, wav, o)
  const r = await asr.recognize(specOf(m, { language }), pcmOf(wav), { hotwords: m.hotwords ? wordsOf(words) : [] }).catch(async (e) => { throw await engineFailed(e, m) })
  return { text: r.text, engine: m.label, ms: r.ms, ...(r.lang ? { lang: r.lang } : {}) }
}

// ---------- On the Mac itself (native/bridgespeech) ----------
export const appleBin = () => { const f = process.env.BRIDGE_SPEECH || path.join(ROOT, 'native', 'bin', 'bridgespeech'); return (IS_MAC || process.env.BRIDGE_SPEECH) && fs.existsSync(f) ? f : null }
const appleKept = new Map() // language -> { at, st }
// { available, installed, locale, why }: kept a minute.
async function appleStatus(language) {
  const lang = language && language !== 'auto' ? language : 'auto'
  const hit = appleKept.get(lang)
  if (hit && Date.now() - hit.at < 60_000) return hit.st
  const bin = appleBin()
  let st = { available: false, why: IS_MAC ? 'Needs macOS 26 or later' : 'Only on a Mac' }
  if (bin) try { st = JSON.parse(await run(bin, ['status', lang], 20000)) } catch (e) { console.error(`Speech to text: the Mac's own speech didn't say whether it's here (${failures.codesLine(failures.codes(e)) || 'no code'})`); st = { available: false, why: 'The Mac\'s own speech didn\'t answer' } }
  appleKept.set(lang, { at: Date.now(), st })
  return st
}
async function apple(wav, { language }) {
  const bin = appleBin()
  if (!bin) throw fatal(`Transcribing on the Mac itself needs macOS 26 or later. Pick another engine in ${placeEn('meetings')}.`)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-speech-'))
  try {
    fs.writeFileSync(path.join(tmp, 'in.wav'), wav)
    const text = await run(bin, ['file', path.join(tmp, 'in.wav'), language && language !== 'auto' ? language : 'auto'], 300000)
      .catch((e) => { throw /language|macOS 26/.test(e.message) && !rawIn(e.message) ? tagged(fatal(e.message), 'fail.speech.apple') : tagged(new Error('The Mac\'s own speech couldn\'t turn this into text. Try again; if it keeps happening, report it.'), 'fail.speech.apple', { detail: e.message }) })
    return { text: String(text).trim(), engine: 'the Mac\'s own speech' }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
}

// ---------- Services ----------
// key: the setting it uses (saved in Settings › Model Providers). price: per hour of audio, list
// price in October 2026, to help pick; the service's own page is what counts.
const speechCat = (id) => catalog().speech?.[id] || { models: [], price: {} }
export const SERVICES = {
  openai: { label: 'OpenAI', key: 'OPENAI_API_KEY', base: (e) => (e.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''), models: [...speechCat('openai').models], price: { ...speechCat('openai').price }, style: 'openai' },
  groq: { label: 'Groq', key: 'GROQ_API_KEY', base: () => 'https://api.groq.com/openai/v1', models: [...speechCat('groq').models], price: { ...speechCat('groq').price }, style: 'openai' },
  mistral: { label: 'Mistral (Voxtral)', key: 'MISTRAL_API_KEY', base: () => 'https://api.mistral.ai/v1', models: [...speechCat('mistral').models], price: { ...speechCat('mistral').price }, style: 'openai' },
  together: { label: 'Together AI', key: 'TOGETHER_API_KEY', base: () => 'https://api.together.ai/v1', models: [...speechCat('together').models], price: { ...speechCat('together').price }, style: 'openai' },
  deepgram: { label: 'Deepgram', key: 'DEEPGRAM_API_KEY', models: [...speechCat('deepgram').models], price: { ...speechCat('deepgram').price }, style: 'deepgram' },
  elevenlabs: { label: 'ElevenLabs Scribe', key: 'ELEVENLABS_API_KEY', models: [...speechCat('elevenlabs').models], price: { ...speechCat('elevenlabs').price }, style: 'elevenlabs' },
  assemblyai: { label: 'AssemblyAI', key: 'ASSEMBLYAI_API_KEY', models: [...speechCat('assemblyai').models], price: { ...speechCat('assemblyai').price }, style: 'assemblyai' },
  gemini: { label: 'Google Gemini', key: 'GEMINI_API_KEY', models: [...speechCat('gemini').models], price: { ...speechCat('gemini').price }, style: 'gemini' },
  custom: { label: 'Another OpenAI-style service', key: 'SPEECH_API_KEY', base: (e) => String(e.SPEECH_BASE_URL || '').replace(/\/$/, ''), models: [], style: 'openai', custom: true },
}

// A service's answer, or why it didn't do it, in words (what it said itself is the error's detail:
// its codes go to the log, failures.js, never its words).
async function answer(r, label) {
  const j = await r.json().catch(() => ({}))
  const theirs = String(j.error?.message || j.error || j.message || j.detail?.message || j.err_msg || '').slice(0, 300)
  if (r.status === 401 || r.status === 403) throw tagged(fatal(`${label} turned the key down. Check it in ${placeEn('providers')}.`), 'fail.speech.serviceKey', { detail: `${label} (${r.status}): ${theirs}` })
  if (r.status === 429 || /quota|rate.?limit|usage limit|credits/i.test(theirs)) throw tagged(new Error(`${label} is at a usage limit for now. Try again later, or pick another engine in ${placeEn('meetings')}.`), 'fail.speech.serviceLimit', { detail: `${label} (${r.status}): ${theirs}` })
  if (!r.ok) throw tagged(new Error(`${label} couldn't turn this into text${r.status >= 500 ? ': it had a problem of its own' : ''}. Try again in a minute, or pick another engine in ${placeEn('meetings')}.`), 'fail.speech.service', { detail: `${label} (${r.status}): ${theirs}` })
  return j
}

// A speech service that couldn't be reached, or took too long, says so (a failed fetch's own words go
// to the log).
async function service(id, wav, o) {
  try { return await serviceAsk(id, wav, o) } catch (e) {
    if (e?.failure || e?.fatal || aiConsent.isConsent?.(e)) throw e
    const label = SERVICES[id]?.label || 'The speech service'
    if (e?.name === 'TimeoutError' || /took too long/.test(e?.message)) throw tagged(new Error(`${label} took too long to answer. Try again, or pick another engine in ${placeEn('meetings')}.`), 'fail.speech.service', { detail: e.message })
    if (/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ETIMEDOUT|socket/i.test(`${e?.message} ${e?.cause?.code || ''}`)) throw tagged(new Error(`Can't reach ${label}. Check the internet connection and try again.`), 'fail.speech.network', { detail: `${e.message} ${e?.cause?.code || ''}` })
    throw tagged(new Error(rawIn(e?.message) ? `${label} couldn't turn this into text. Try again; if it keeps happening, report it.` : e.message), 'fail.speech.service', { detail: e?.message })
  }
}
async function serviceAsk(id, wav, { cfg, language, prompt }) {
  // Asked for from a phone: not to a speech service elsewhere until you've allowed it there (aiconsent.js).
  aiConsent.needSpeech(id)
  const s = SERVICES[id]
  const e = env()
  const key = e[s.key] || (id === 'gemini' && (e.GOOGLE_API_KEY || e.GOOGLE_GENERATIVE_AI_API_KEY))
  if (!key && !s.custom) throw tagged(fatal(`No ${s.label} key saved. Add one in ${placeEn('providers')}, or pick another engine in ${placeEn('meetings')}.`), 'fail.speech.serviceKey')
  const model = cfg?.meetings?.serviceModel?.[id] || (s.custom ? e.SPEECH_MODEL : s.models[0])
  const lang = language && language !== 'auto' ? language : null
  const timeout = AbortSignal.timeout(120_000)
  if (s.style === 'openai') {
    const base = s.base(e)
    if (!base) throw fatal(`Give the service's address in ${placeEn('providers')} › Another speech service.`)
    const form = new FormData()
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav')
    form.append('model', model || 'whisper-1')
    form.append('response_format', 'json')
    if (lang) form.append('language', lang)
    if (prompt) form.append('prompt', prompt.slice(0, 600))
    const j = await answer(await fetch(`${base}/audio/transcriptions`, { method: 'POST', headers: key ? { Authorization: `Bearer ${key}` } : {}, body: form, signal: timeout }), s.label)
    return { text: j.text || '', engine: `${s.label} ${model}` }
  }
  if (s.style === 'deepgram') {
    const q = new URLSearchParams({ model, smart_format: 'true', punctuate: 'true', language: lang || 'multi' })
    const j = await answer(await fetch(`https://api.deepgram.com/v1/listen?${q}`, { method: 'POST', headers: { Authorization: `Token ${key}`, 'Content-Type': 'audio/wav' }, body: wav, signal: timeout }), s.label)
    return { text: j.results?.channels?.[0]?.alternatives?.[0]?.transcript || '', engine: `${s.label} ${model}` }
  }
  if (s.style === 'elevenlabs') {
    const form = new FormData()
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav')
    form.append('model_id', model)
    form.append('tag_audio_events', 'false')
    if (lang) form.append('language_code', lang)
    const j = await answer(await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: timeout }), s.label)
    return { text: j.text || '', engine: `${s.label}` }
  }
  if (s.style === 'assemblyai') {
    const h = { authorization: key }
    const up = await answer(await fetch('https://api.assemblyai.com/v2/upload', { method: 'POST', headers: { ...h, 'Content-Type': 'application/octet-stream' }, body: wav, signal: timeout }), s.label)
    const t = await answer(await fetch('https://api.assemblyai.com/v2/transcript', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ audio_url: up.upload_url, ...(lang ? { language_code: lang } : { language_detection: true }) }), signal: timeout }), s.label)
    const end = Date.now() + 120_000
    while (Date.now() < end) {
      const j = await answer(await fetch(`https://api.assemblyai.com/v2/transcript/${t.id}`, { headers: h, signal: AbortSignal.timeout(20_000) }), s.label)
      if (j.status === 'completed') return { text: j.text || '', engine: s.label }
      if (j.status === 'error') throw tagged(new Error(`${s.label} couldn't turn this into text. Try again, or pick another engine in ${placeEn('meetings')}.`), 'fail.speech.service', { detail: `${s.label}: ${j.error || 'failed'}` })
      await new Promise((r) => setTimeout(r, 1000))
    }
    throw tagged(new Error(`${s.label} took too long to answer. Try again, or pick another engine in ${placeEn('meetings')}.`), 'fail.speech.service')
  }
  if (s.style === 'gemini') {
    const body = { contents: [{ role: 'user', parts: [
      { inline_data: { mime_type: 'audio/wav', data: Buffer.from(wav).toString('base64') } },
      { text: `Transcribe this audio exactly as spoken${lang ? ` (language: ${lang})` : ''}. Write only the words said, with normal punctuation. If nothing is said, write nothing.${prompt ? ` Names and terms that may come up: ${prompt.slice(0, 300)}` : ''}` },
    ] }], generationConfig: { temperature: 0 } }
    const j = await answer(await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: timeout }), s.label)
    return { text: (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim(), engine: `${s.label} ${model}` }
  }
  throw fatal('Unknown speech engine')
}

// ---------- What meetings.js and voice.js call ----------
// The engine you picked; or with none picked, a speech model on this computer when it's ready,
// else the Mac's own when it has one, else a speech model (which then says what it needs). auto:
// that last pick, kept. The Mac's own picked on a computer without it (a config from a Mac): a
// speech model instead, and Settings says so.
let auto = { at: 0, id: 'local' }
// The Mac's own speech is here, but not for the language asked for (its other answers mean it isn't here at all).
const langOnly = (mac) => !!mac.installed || /language|locale/i.test(mac.why || '')
const picked = (cfg) => { const e = cfg?.meetings?.engine; return e && (e === 'local' || e === 'apple' || SERVICES[e]) ? e : null }
export const engineOf = (cfg) => picked(cfg) || auto.id
// The model picked for this computer, downloaded, and what runs it here.
const localReady = async (cfg) => { await fit(); return runnable(localModel(cfg)) }
async function pickAuto(cfg) {
  if (Date.now() - auto.at < 60_000) return auto.id
  auto = { at: Date.now(), id: (await localReady(cfg)) ? 'local' : (await appleStatus(cfg?.meetings?.language)).available ? 'apple' : 'local' }
  return auto.id
}
// How many stretches at once: one on this computer (they'd share the chip), a few for a service.
export const parallel = (cfg) => (['local', 'apple'].includes(engineOf(cfg)) ? 1 : 3)
export async function transcribe(wav, o = {}) {
  let id = picked(o.cfg) || await pickAuto(o.cfg)
  const mac = id === 'local' || id === 'apple' ? await appleStatus(o.cfg?.meetings?.language) : null
  if (id === 'apple' && !mac.available && !langOnly(mac)) id = 'local'
  // A speech model picked but not on this computer yet: the Mac's own speech stands in when it has
  // your language, so a recording still turns into text instead of waiting on a download.
  if (id === 'local' && !(await localReady(o.cfg)) && mac.available) id = 'apple'
  if (id === 'local') {
    const { r, used } = await localOrElse(wav, o, mac)
    heard(used, wav)
    return r
  }
  const out = await (id === 'apple' ? apple(wav, o) : service(id, wav, o))
  heard(id, wav)
  return out
}
// The speech service you picked for meetings, with its key or address saved (allowed there already).
const serviceReady = (id) => { const s = SERVICES[id]; const e = env(); return !!s && (s.custom ? !!e.SPEECH_BASE_URL : !!(e[s.key] || (id === 'gemini' && (e.GOOGLE_API_KEY || e.GOOGLE_GENERATIVE_AI_API_KEY)))) }
// The speech model picked, on this computer; when it can't run (the engine couldn't start or load it,
// or its files were damaged and are downloading again), another way that works, so what was said still
// turns into text: another speech model already downloaded that runs here (in the list's order:
// Parakeet, then the lighter Whisper models, Large last), then the Mac's own speech, then the speech
// service you picked for meetings, if you did (cloud: false, for a dictation or a voice note: that
// service was allowed for meetings, not for them, so it's only offered: offer on the error, { id,
// label }, which the page asks for with a click, voice() via). The first that answers writes it, and
// fellBack says so ({ from, fromLabel, to, why, files, downloading }, note: a line to show). Nothing
// works: the picked model's own error, in its words. { r, used } (used: what wrote it, for usage stats).
const loggedAt = new Map() // what localOrElse said -> when it was last logged
async function localOrElse(wav, o, mac, { cloud = true } = {}) {
  const m = o.model || localModel(o.cfg)
  try { return { r: await local(wav, o), used: localEngine(o.cfg) } } catch (e) {
    if (!e?.engine && !(e?.needs === 'model' && partly(m))) throw e
    const tries = []
    for (const x of offered()) if (x.id !== m.id && runnable(x)) tries.push({ label: x.label, used: x.whisper ? 'whisper' : 'parakeet', run: () => local(wav, { ...o, fetch: false, model: x }) })
    if (mac?.available) tries.push({ label: 'the Mac\'s own speech', used: 'apple', run: () => apple(wav, o) })
    const svc = o.cfg?.meetings?.engine
    const svcHere = svc && SERVICES[svc] && serviceReady(svc)
    if (svcHere && cloud) tries.push({ label: SERVICES[svc].label, used: svc, run: () => service(svc, wav, o) })
    for (const t of tries) {
      let r
      try { r = await t.run() } catch (e2) { console.error(`Speech to text: ${t.label} couldn't stand in for ${m.label} either: ${e2.message}`); continue }
      const files = e.kind === 'model' || e.needs === 'model'
      const dl = downloading(m.id)
      const fellBack = { from: m.id, fromLabel: m.label, to: t.label, why: e.message, files, downloading: !!(dl && !dl.error) }
      const note = `${m.label} couldn't ${files || e.kind === 'load' ? 'load' : 'run'} here, so this used ${t.label}.${fellBack.downloading ? ` ${m.label} is downloading again.` : ''}`
      // (Logged once in 10 minutes for the same reason: a meeting asks for every stretch.)
      const said = `${note} (${e.message})`
      if (Date.now() - (loggedAt.get(said) || 0) > 10 * 60_000) { loggedAt.set(said, Date.now()); console.error(`Speech to text: ${said}`) }
      return { r: { ...r, fellBack, note }, used: t.used }
    }
    if (svcHere && !cloud) e.offer = { id: svc, label: SERVICES[svc].label }
    throw e
  }
}
// Usage stats: minutes of speech turned into text, by engine (parakeet or whisper on this computer,
// apple, or the service's id); a 16 kHz mono WAV is 32,000 bytes a second.
const localEngine = (cfg) => (localModel(cfg)?.runtime === 'whisper' ? 'whisper' : 'parakeet')
const heard = (engine, wav) => counts.transcribed(engine, Math.max(0, (wav?.length || 44) - 44) / 32000).catch(() => {})
// A voice note or a dictation: on this computer only (a service is for meetings you pick it for).
// The model picked in Settings › Voice & Meetings (or the Mac's own, picked there); not downloaded yet, the
// Mac's own speech stands in when it can; else the model says what it needs (needs: 'model').
// Names in meeting memory come out spelled its way.
// The model picked can't run (it couldn't start or load, or its files were damaged): another that
// works writes it (localOrElse), and fellBack and note say so (the page shows the line), so you can
// still dictate while it's put right.
// via: the speech service picked for meetings, asked for this one recording with a click (the
// error's offer); never one not picked there.
export async function voice(wav, o = {}) {
  const lang = o.cfg?.voice?.language || o.cfg?.meetings?.language
  if (o.via) {
    if (o.via !== o.cfg?.meetings?.engine || !SERVICES[o.via] || !serviceReady(o.via)) throw Object.assign(fatal('That speech service isn\'t the one picked for meetings, so it isn\'t used for this.'), { status: 409 })
    const r = await service(o.via, wav, { ...o, language: lang })
    heard(o.via, wav)
    return { ...r, text: memory.fix(spoken(r.text)) }
  }
  const mac = await appleStatus(lang)
  const useMac = (o.cfg?.speech?.model === 'apple' && mac.available) || (!(await localReady(o.cfg)) && mac.available)
  let r
  let used = 'apple'
  if (useMac) r = await apple(wav, { ...o, language: lang })
  else ({ r, used } = await localOrElse(wav, { ...o, language: lang, fetch: false }, mac, { cloud: false }))
  heard(used, wav)
  return { ...r, text: memory.fix(spoken(r.text)) }
}
// Loaded ahead of a voice note or a dictation while you talk (POST /api/voice/warm), so the words
// don't wait for the model after it let go of its memory (letgo.js): resolves once it's in, with
// { was: 'loaded' | 'loading' | null, label }; null when nothing loads here for it (the Mac's own
// speech, a model not downloaded or that can't run here).
export async function warmVoice(cfg) {
  if (cfg?.speech?.model === 'apple') return null
  await fit()
  const m = localModel(cfg)
  if (!runnable(m)) return null
  const lang = cfg?.voice?.language || cfg?.meetings?.language
  if (m.runtime === 'whisper') {
    const was = server && server.model === fileOf(m) && server.proc.exitCode === null ? (server.loading ? 'loading' : 'loaded') : null
    if (!(await whisperServer(fileOf(m)).catch(() => null))) return null
    return { was, label: m.label }
  }
  const r = await asr.warm(specOf(m, { language: lang }))
  return { was: r.was, label: m.label }
}
// The name of the speech model a process has loaded (asr.js's key: "parakeet-v3", "whisper-small:en").
export const labelOfKey = (key) => modelById(String(key || '').split(':')[0])?.label || null

// Live words while you talk (livewords.js): the speech model a dictation would use, when it's
// Parakeet, it runs here and it's downloaded ({ model }); else why not ({ why }): the Mac's own
// speech or a Whisper model picked (Whisper hears a recording whole, 30 seconds at a time, too slow
// to hear it again every second), nothing here can run it, or the model isn't here yet (then the
// Mac's own speech may stand in, and it hears a recording whole).
export async function liveModel(cfg) {
  if (cfg?.speech?.model === 'apple') return { why: 'apple' }
  await fit()
  const m = localModel(cfg)
  if (m.whisper) return { why: 'whisper' }
  if (!shown(m.id)) return { why: 'cant' }
  if (!have(m)) return { why: 'model', id: m.id }
  return { model: m }
}
// Whether meetings still wait for the speech model picked (meetings.js watchSpeech): { waiting, model,
// download }. Not waiting: it's here, or something else transcribes them, or it can't run here (then
// trying says why). download: as downloading() has it.
export async function waitsFor(cfg) {
  const st = await status(cfg)
  const m = localModel(cfg)
  return { waiting: !st.ready && st.engine === 'local' && !have(m) && shown(m.id), model: m.id, download: downloading(m.id) }
}
// Whether a speech model's files are all here.
export const isHere = (id) => { const m = id && modelById(id); return !!m && have(m) }
// A speech model's name and how its download is doing, for a meeting that waits for it.
export const modelNamed = (id) => { const m = id && modelById(id); return m ? { label: m.label, percent: downloading(m.id)?.percent ?? null } : null }
// The words in a piece of 16 kHz PCM (an Int16Array), by that model, spelled as voice() spells them:
// { text, ms }, ms the decoding alone (not loading the model).
export async function decodeLive(m, pcm, words) {
  const r = await asr.recognize(specOf(m), pcm, { hotwords: m.hotwords ? wordsOf(words) : [] })
  return { text: memory.fix(spoken(r.text)), ms: r.decodeMs }
}
// Ready before you record: the model there, or downloading it now.
export async function prepare(cfg) {
  if (!picked(cfg)) await pickAuto(cfg).catch(() => {})
  if (engineOf(cfg) !== 'local') return
  await fit()
  const m = localModel(cfg)
  if (!have(m)) { try { fetchModel(m.id) } catch { /* can't run here: the transcript says why */ } }
  if (m.runtime !== 'whisper') return
  if (!has(path.join(DIR(), VAD.file))) fetchModel('vad')
  else if (have(m)) whisperServer(fileOf(m)).catch(() => {})
}

// What runs speech models on this computer: 'sherpa-onnx' (Bridge AI's own engine), 'whisper.cpp'
// (where that can't run and whisper.cpp is installed), or null (neither), with why the first can't.
const engineHere = (f) => ({ engine: f.sherpa.ok ? 'sherpa-onnx' : f.whisperHere ? 'whisper.cpp' : null, engineWhy: f.sherpa.ok ? null : f.sherpa.why })

// One model as Settings shows it: what it is, whether it's here, ready to run, or downloading.
const modelInfo = (x) => ({
  id: x.id, runtime: x.runtime, whisper: !!x.whisper, label: x.label, short: x.short || x.label, note: x.note, mb: x.mb, best: !!x.best, languages: x.languages, license: x.license, by: x.by,
  have: have(x), partly: partly(x), downloading: progress(x.id), usable: shown(x.id), why: plainWhy(x.id),
})
// What a speech model on this computer needs before it can transcribe: null (ready) or 'model' (its
// download).
const localNeeds = (m) => (!have(m) ? 'model' : null)

// Everything Settings › Voice & Meetings shows: the engines, which are ready, the models offered
// on this computer and their downloads, and what isn't offered here and why (for diagnostics).
export async function status(cfg) {
  const e = env()
  const f = await fit()
  const mac = await appleStatus(cfg?.meetings?.language)
  const m = localModel(cfg)
  const localIsReady = runnable(m)
  if (!picked(cfg)) auto = { at: Date.now(), id: localIsReady ? 'local' : mac.available ? 'apple' : 'local' }
  let engine = engineOf(cfg)
  // The Mac's own speech picked, on a computer without it: a speech model instead, said once.
  const engineFellBack = engine === 'apple' && !mac.available && !langOnly(mac) ? { from: 'apple', fromLabel: 'The Mac\'s own speech', to: m.id, toLabel: m.label, why: mac.why || null } : null
  if (engineFellBack) engine = 'local'
  const services = Object.entries(SERVICES).map(([id, s]) => ({ id, label: s.label, key: s.key, ready: s.custom ? !!e.SPEECH_BASE_URL : !!(e[s.key] || (id === 'gemini' && (e.GOOGLE_API_KEY || e.GOOGLE_GENERATIVE_AI_API_KEY))), models: s.models, model: cfg?.meetings?.serviceModel?.[id] || s.models[0] || e.SPEECH_MODEL || '', price: s.price || {}, custom: !!s.custom }))
  // A speech model picked but not here yet: the Mac's own speech stands in (transcribe() above).
  const standIn = engine === 'local' && !localIsReady && mac.available ? 'apple' : null
  // Ready to transcribe, and if not, what it needs (Meetings shows it before you record).
  const ready = standIn ? true : engine === 'local' ? localIsReady : engine === 'apple' ? !!mac.available : !!services.find((x) => x.id === engine)?.ready
  const needs = ready ? null : engine === 'local' ? localNeeds(m) || 'model' : engine === 'apple' ? 'apple' : 'key'
  return {
    engine,
    auto: !picked(cfg),
    ready,
    needs,
    standIn,
    apple: { available: !!mac.available, installed: !!mac.installed, locale: mac.locale || null, why: mac.available ? null : mac.why || null },
    local: {
      ready: localIsReady,
      runtime: m.runtime,
      // What runs them here, for Settings to say (whisper.cpp only where sherpa-onnx can't run).
      ...engineHere(f),
      model: m.id,
      default: DEFAULT,
      models: offered().map((x) => modelInfo(x)),
      // What earlier versions downloaded for whisper.cpp, which nothing uses now (Settings offers
      // to remove it).
      earlier: await earlier(),
    },
    // A pick that can't work here, and what's used instead (Settings says so once).
    fellBack: fellBack(cfg) || engineFellBack,
    // Not offered on this computer, and why: for diagnostics, not for the lists.
    hidden: (f.whisperHere ? ALL : MODELS).filter((x) => !shown(x.id)).map((x) => ({ id: x.id, label: x.label, why: f.models.get(x.id)?.why || null })),
    machine: { platform: f.m.platform, arch: f.m.arch, os: f.m.os, glibc: f.m.glibc, rosetta: f.m.rosetta, emulated: f.m.emulated, docker: f.m.docker, memGB: f.m.memGB, sherpa: f.probe },
    services,
    language: cfg?.meetings?.language || 'auto',
    mac: IS_MAC,
  }
}

// What voice notes and dictation use, and whether they're ready (the message box's mic, the
// dictation key, Settings › Voice & Meetings): engine 'local' (a speech model) or 'apple'; standIn: the Mac's
// own speech answering until the model is here; needs: what's missing ('model').
export async function voiceStatus(cfg) {
  await fit()
  const mac = await appleStatus(cfg?.voice?.language || cfg?.meetings?.language)
  const m = localModel(cfg)
  const wantMac = cfg?.speech?.model === 'apple'
  const needs = localNeeds(m)
  const engine = wantMac && mac.available ? 'apple' : 'local'
  // (A model that was here and broke, downloading again: another already here that runs stands in.)
  const other = needs && partly(m) ? offered().find((x) => x.id !== m.id && runnable(x)) : null
  const standIn = engine === 'local' && needs && mac.available ? 'apple' : engine === 'local' && other ? other.id : null
  return {
    ready: engine === 'apple' || !needs || !!standIn,
    engine,
    standIn,
    needs: engine === 'apple' || standIn ? null : needs,
    // Waiting on the model while the Mac's own stands in: it's offered, not needed.
    could: standIn && needs === 'model' ? 'model' : null,
    model: modelInfo(m),
    apple: { available: !!mac.available, why: mac.available ? null : mac.why || null },
    fellBack: fellBack(cfg) || (wantMac && !mac.available ? { from: 'apple', fromLabel: 'The Mac\'s own speech', to: m.id, toLabel: m.label, why: mac.why || null } : null),
  }
}
