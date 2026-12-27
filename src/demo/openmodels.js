// The demo's Open Models (GET /llm, as server/llm.js status() answers): one downloaded and in use on
// the Studio Mac, a few that would fit, and what's too big. Downloading and searching need the app.
const m = (id, label, by, license, gb, more) => ({ id, label, by, license, mb: gb * 1000, custom: false, level: 'good', good: [], recommended: false, have: false, using: false, downloading: null, paused: null, ...more })
const about = (low, high) => ({ low, high, measured: false })
export const demoModels = () => {
  const using = m('gemma-4-e4b', 'Gemma 4 E4B', 'Google', 'Apache-2.0', 4.6, { have: true, using: true, disk: 4.6e9, words: { low: 22, high: 22, measured: true }, good: ['writing', 'summaries'], pages: 40, takes: 5.9 })
  return {
    offered: true, why: null, runtime: { ok: true, why: null }, using, loadedModel: null, short: null, hubKey: false,
    recommended: { id: 'gpt-oss-20b', label: 'GPT-OSS 20B', memGB: 24 },
    computer: { memGB: 24, chip: 'Apple M4', card: null, cardGB: null, processorOnly: false, upToGB: 14, freeDisk: 312e9, freeMemGB: null },
    models: [
      using,
      m('gpt-oss-20b', 'GPT-OSS 20B', 'OpenAI', 'Apache-2.0', 12.1, { recommended: true, words: about(15, 25), good: ['reasoning', 'coding'], pages: 40, takes: 13.6 }),
      m('phi-4', 'Phi-4 14B', 'Microsoft', 'MIT', 8.4, { words: about(6, 9), good: ['reasoning', 'writing'], pages: 20, takes: 12 }),
      m('gemma-4-e2b', 'Gemma 4 E2B', 'Google', 'Apache-2.0', 3.2, { words: about(30, 45), good: ['quick', 'writing'], pages: 40, takes: 4.2 }),
    ],
    hidden: [
      m('gemma-4-31b', 'Gemma 4 31B', 'Google', 'Apache-2.0', 18, { level: 'no', code: 'memory', needs: 48, good: ['writing', 'reasoning', 'long'], takes: 24 }),
      m('gpt-oss-120b', 'GPT-OSS 120B', 'OpenAI', 'Apache-2.0', 63, { level: 'no', code: 'memory', needs: 96, good: ['reasoning', 'coding'], takes: 66 }),
    ],
  }
}
