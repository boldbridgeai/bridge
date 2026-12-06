// List prices for models reached with an API key, in US dollars per million tokens: what's read,
// what's written, and what's read from the provider's cache. Loaded from shared/model-catalog.json
// as of AS_OF, so a cost is worked out on this computer with nothing fetched. Only the
// providers you pay by the token with a key you saved: a plan (a sign-in), a cloud (Azure,
// Bedrock and Vertex price by contract and region) and a model on this computer have no cost, and
// a model not listed here says so rather than guess. OpenRouter says each answer's cost itself.
import { catalog, onCatalogChange } from '../shared/model-catalog.js'

export let AS_OF = catalog().asOf

// [route, model name or the start of one, [in, out, cache read]]. The longest name that fits wins,
// so "gpt-5-mini" isn't priced as "gpt-5", and a dated name ("claude-sonnet-4-5-20250929") as its model.
const buildTable = (c) => Object.entries(c.prices || {})
  .flatMap(([route, map]) => Object.entries(map).map(([name, triple]) => [route, name, triple]))
  .sort((a, b) => b[1].length - a[1].length)

let TABLE = buildTable(catalog())
onCatalogChange((next) => { AS_OF = next.asOf; TABLE = buildTable(next) })
// Anthropic charges a quarter more than reading for what's written to its cache.
const WRITE = { anthropic: 1.25 }

const fits = (name, model) => model === name || model.startsWith(`${name}-`) || model.startsWith(`${name}@`)
export const priced = (route) => TABLE.some((x) => x[0] === route) || route === 'openrouter'
// The price of a model, or null.
export function priceOf(route, model) {
  const m = String(model || '').toLowerCase()
  const hit = TABLE.find(([r, name]) => r === route && fits(name, m))
  return hit ? { in: hit[2][0], out: hit[2][1], cached: hit[2][2] } : null
}
// What one answer cost: { in, out, cached, written } tokens (in counts the cached and written
// parts), or null when there's no price for it. A cost the provider said (OpenRouter) is taken as is.
export function costOf(route, model, u) {
  if (typeof u?.cost === 'number') return u.cost
  if (u?.in == null && u?.out == null) return null
  const p = priceOf(route, model)
  if (!p) return null
  const cached = u.cached || 0, written = u.written || 0
  const plain = Math.max(0, (u.in || 0) - cached - written)
  return (plain * p.in + cached * p.cached + written * p.in * (WRITE[route] || 1) + (u.out || 0) * p.out) / 1e6
}
