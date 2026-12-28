// The demo's Open Models (GET /llm, as server/llm.js status() answers, and GET /llm/catalog): one
// downloaded and in use on the Studio Mac, others that would run, and some that need a larger
// computer. Downloading and searching Hugging Face need the app.
const m = (id, label, by, license, gb, out, least, well, more) => ({
  id, label, by, license, out, least, well, needs: well, mb: gb * 1000, billions: gb * 1.6, gpu: gb >= 3.5, custom: false, level: least > 24 ? 'no' : 'good', code: least > 24 ? 'memory' : null,
  why: least > 24 ? `${label} needs ${least} GB of memory; this computer has 24 GB` : null, good: [], recommended: false, have: false, using: false, downloading: null, paused: null, ...more,
})
const about = (low, high) => ({ low, high, measured: false })
export const demoModels = () => {
  const using = m('gemma-4-e4b', 'Gemma 4 E4B', 'Google', 'Apache-2.0', 4.6, '2026-03-02', 16, 16, { have: true, using: true, disk: 4.6e9, words: { low: 22, high: 22, measured: true }, good: ['writing', 'summaries'], pages: 40, takes: 5.9, card: 6 })
  return {
    offered: true, why: null, runtime: { ok: true, why: null }, using, loadedModel: null, short: null, hubKey: false, machine: { platform: 'darwin' },
    recommended: { id: 'gpt-oss-20b', label: 'GPT-OSS 20B', memGB: 24 },
    computer: { memGB: 24, chip: 'Apple M4', card: null, cardGB: null, processorOnly: false, upToGB: 14, freeDisk: 312e9, freeMemGB: null, system: { macos: '13.3' } },
    models: [
      using,
      m('gpt-oss-20b', 'GPT-OSS 20B', 'OpenAI', 'Apache-2.0', 12.1, '2025-08-04', 24, 24, { recommended: true, words: about(15, 25), good: ['reasoning', 'coding'], agents: ['codex', 'claude'], pages: 40, takes: 13.6, card: 16 }),
      m('gemma-4-26b-a4b', 'Gemma 4 26B-A4B', 'Google', 'Apache-2.0', 14.6, '2026-03-11', 24, 32, { level: 'tight', words: about(15, 25), good: ['writing', 'summaries', 'long'], pages: 10, takes: 16.2, card: 24 }),
      m('phi-4', 'Phi-4 14B', 'Microsoft', 'MIT', 8.4, '2024-12-11', 16, 24, { words: about(6, 9), good: ['reasoning', 'writing'], pages: 20, takes: 12, card: 16 }),
      m('gemma-4-e2b', 'Gemma 4 E2B', 'Google', 'Apache-2.0', 2.8, '2026-03-02', 8, 8, { words: about(30, 45), good: ['quick', 'writing'], pages: 40, takes: 4.2, card: 4 }),
    ],
    hidden: [
      m('gemma-4-31b', 'Gemma 4 31B', 'Google', 'Apache-2.0', 18, '2026-03-11', 32, 48, { good: ['writing', 'reasoning', 'long'], takes: 24, card: 24 }),
      m('gpt-oss-120b', 'GPT-OSS 120B', 'OpenAI', 'Apache-2.0', 63, '2025-08-04', 96, 96, { good: ['reasoning', 'coding'], takes: 66, card: 96 }),
    ],
  }
}
export const demoCatalogue = () => ({
  models: [
    m('qwen3.5-9b', 'Qwen3.5 9B', 'Alibaba', 'Apache-2.0', 5.7, '2026-02-27', 16, 16, { words: about(9, 15), good: ['coding', 'reasoning', 'long'], pages: 40, takes: 7.4, card: 8 }),
    m('ministral-3-14b', 'Ministral 3 14B 2512', 'Mistral AI', 'Apache-2.0', 8.2, '2025-10-31', 16, 16, { words: about(6, 9), good: ['writing', 'long'], pages: 20, takes: 11.5, card: 12 }),
    m('lfm2.5-8b-a1b', 'LFM2.5 8B-A1B', 'Liquid AI', 'LFM 1.0', 5.2, '2026-05-28', 16, 16, { words: about(40, 65), good: ['quick', 'summaries'], pages: 40, takes: 6.2, card: 8 }),
    m('devstral-small-2', 'Devstral Small 2 24B 2512', 'Mistral AI', 'Open weights', 14.3, '2025-11-28', 24, 32, { level: 'tight', slow: true, words: about(4, 5), good: ['coding', 'long'], pages: 8, takes: 16.4, card: 24 }),
    m('qwen3.6-35b-a3b', 'Qwen3.6 35B-A3B', 'Alibaba', 'Apache-2.0', 20.5, '2026-04-15', 32, 48, { good: ['coding', 'reasoning', 'long'], takes: 22, card: 24 }),
  ].map((x) => ({ ...x, untried: true })),
})
