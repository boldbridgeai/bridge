// Everyone who may ask a computer for what only a person may do (server/index.js personOf), for a
// suite to try a route as each: ask(method, path, body) -> { status, json }, a refusal's words in
// json.error. kit: started with window: true and given relay's relay.json (startRelay).
//   refused: a program there with Bridge AI's key (the CLI, Chief of Staff's `bridge`, `bridge-ai
//   mcp`, a bot's tools), an agent with the agents' key, a browser tab let in (its cookie), a phone
//   paired and not kept yet (New), another of your computers paired and kept, and the computer's own
//   window's proof through Tailscale.
//   people: the computer's own app window, and a phone paired with it and kept.
import crypto from 'node:crypto'
import { until, rawFetch, windowFetch } from './harness.mjs'
import { linkAs } from './linkclient.mjs'

export async function askers(kit, relay) {
  if (!(await until(async () => (await kit.api('/relay')).online, 20000, 200))) throw new Error(`${kit.url} didn't connect to its relay`)
  const links = []
  const answer = async (r) => ({ status: r.status, json: await r.json().catch(() => null) })
  const by = (f, headers = {}) => (method, p, body) => f(`${kit.url}${p}`, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }).then(answer)
  // A device paired with Pair a device's code (a phone, or a computer as it says sealed), kept or not.
  const paired = async (name, { keep, computer = false }) => {
    const c = await linkAs(relay.url, { code: (await kit.api('/relay/pair', {})).pairing.code, name, about: { name, ...(computer ? { kind: 'computer' } : {}) } })
    if (!c.deviceId) throw new Error(`${name} didn't pair: ${JSON.stringify(c.refused || c)}`)
    links.push(c)
    await c.request('GET', '/api/version')
    // (Kept once the computer has it: the pairing can land a moment after.)
    if (keep) await until(() => kit.api(`/relay/devices/${c.deviceId}/keep`, {}).then(() => true, () => false), 10000, 100)
    return (method, p, body) => c.request(method, p, body)
  }
  const agentKey = crypto.createHmac('sha256', String(kit.key)).update('bridge-ai agents: pointers and the manual').digest('base64url')
  const refused = {
    'a program with the key': by(fetch),
    "an agent with the agents' key": by(rawFetch, { authorization: `Bearer ${agentKey}` }),
    'a browser tab let in': by(rawFetch, { cookie: `${kit.cookie.name}=${kit.cookie.value}` }),
    'a phone not kept yet': await paired('New phone', { keep: false }),
    'another of your computers': await paired('Laptop', { keep: true, computer: true }),
    "the window's proof through Tailscale": by(windowFetch(kit.windowSecret), { 'tailscale-user-login': 'someone@example.com' }),
  }
  const people = {
    "the computer's own window": by(windowFetch(kit.windowSecret)),
    'a phone paired and kept': await paired('Pocket', { keep: true }),
  }
  return { refused, people, close: () => { for (const c of links) c.close() } }
}
