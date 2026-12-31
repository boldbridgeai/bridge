// herdr's terminal numbers, in Bridge AI's own terminals: a closed one's is given to the next agent
// (herdr does; Bridge AI's own never are), and closing one takes a while. Loaded into a test's server
// (startKit's env: NODE_OPTIONS=--import), so what tells one agent from the next by its number shows.
// BRIDGE_TEST_CLOSE_MS: how long closing one takes (150 unless said).
import { register } from 'node:module'

// (herdr says which conversation each of its agents is in. Here it's found by what was sent to that
// number, so only what was sent since the latest agent there began counts.)
const hooks = `
const FOUND = [['.filter((n) => !w.unknown &&', '.filter((n, i, all) => !w.unknown && !all.slice(i + 1).some((o) => o.opening) &&']]
const SWAPS = [
  ['const paneId = \`\${ws.id}:p\${id()}\`', 'let lowest = 1; while (panes.has(\`w1:p\${lowest}\`)) lowest++; id(); const paneId = \`w1:p\${lowest}\`'],
  ['export async function closeTab(tabId) {', 'export async function closeTab(tabId) { await new Promise((r) => setTimeout(r, Number(process.env.BRIDGE_TEST_CLOSE_MS || 150)));'],
]
export async function load(url, context, next) {
  const r = await next(url, context)
  const swaps = /\\/server\\/runtime\\/builtin\\.js$/.test(url) ? SWAPS : /\\/server\\/whosechat\\.js$/.test(url) ? FOUND : null
  if (!swaps) return r
  let source = String(r.source)
  for (const [from, to] of swaps) { if (!source.includes(from)) throw new Error('pane-numbers.mjs: not there any more: ' + from); source = source.replace(from, () => to) }
  return { ...r, source }
}`
register(`data:text/javascript,${encodeURIComponent(hooks)}`)
