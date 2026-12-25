// A kit with agents that can run on a model of this computer's: stand-ins for Claude Code, Codex and
// OpenCode that ask the address they're given (stand-ins/local-agent.cjs), and for llama-server
// (stand-ins/llama-server.mjs), with small files in the place of downloaded models. Used by
// local-agents and local-agents-ui.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { startKit, until, sleep, TEST, IS_WIN } from './harness.mjs'

const BYTES = crypto.randomBytes(1_500_000)
const SHA = crypto.createHash('sha256').update(BYTES).digest('hex')
export const E4B = 'bridge:gemma-4-e4b'
export const OSS = 'bridge:gpt-oss-20b'
const { MODELS } = await import('../../server/llm.js')

// marks: { model id: the agents it's marked for }, each downloaded. machine: what the computer has.
// agents: which of the three are installed.
export async function localKit(name, { marks = { 'gemma-4-e4b': ['claude', 'codex', 'opencode'], 'gpt-oss-20b': ['codex', 'claude'] }, machine = {}, agents = ['claude', 'codex', 'opencode'], config = {}, env = {}, profile = '', relay = null, ...more } = {}) {
  const kit = await startKit(name, { ...more, config: { setupDone: true, ...config }, env: (at) => {
    const own = {}
    for (const [id, for_] of Object.entries(marks)) {
      const file = MODELS.find((x) => x.id === id).files[0].name
      own[id] = { files: [{ name: file, bytes: BYTES.length, sha256: SHA }], agents: for_ }
      fs.mkdirSync(path.join(at.data, 'models', 'llm', id), { recursive: true })
      fs.writeFileSync(path.join(at.data, 'models', 'llm', id, file), BYTES)
    }
    fs.writeFileSync(path.join(at.data, 'catalog.json'), JSON.stringify(own))
    if (relay) fs.writeFileSync(path.join(at.data, 'relay.json'), JSON.stringify(relay))
    for (const a of agents) fs.writeFileSync(path.join(at.bin, a), `#!/bin/sh\nLOCAL_AGENT=${a} exec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'local-agent.cjs')}" "$@"\n`, { mode: 0o755 })
    return {
      BRIDGE_MACHINE: JSON.stringify({ memGB: 25.8, freeMB: 312000, freeMemGB: 20, ...machine }), BRIDGE_LLM_MODELS: path.join(at.data, 'catalog.json'),
      BRIDGE_LLAMA_SERVER: path.join(TEST, 'stand-ins', 'llama-server.mjs'), BRIDGE_LLAMA_LOG: path.join(at.data, 'llama.log'), BRIDGE_LOCAL_GRACE_MS: '1500', ...env,
    }
  } })
  if (profile) for (const f of ['.profile', '.zprofile']) fs.appendFileSync(path.join(kit.home, f), profile)
  const read = (f) => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }
  const lines = (f) => read(f).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  // A project, trusted by both agents as you'd have trusted it.
  const project = (n) => {
    const d = path.join(kit.home, n)
    fs.mkdirSync(d, { recursive: true })
    return fs.realpathSync(d)
  }
  const agent = async (pane) => (await kit.api('/fleet')).agents.find((a) => a.paneId === pane) || null
  const asked = () => lines(path.join(kit.data, 'llama.log')).filter((l) => l.agent)
  const started = (kind) => lines(path.join(kit.home, `${kind}-started.jsonl`))
  // Done with what it was given: not at work, and nothing on its way to the model.
  const rested = (pane, ms = 30000) => until(async () => { const a = await agent(pane); return a && a.status !== 'working' && !a.local?.phase ? a : null }, ms, 200)
  const send = async (pane, text) => {
    const n = asked().length
    await kit.api(`/agents/${encodeURIComponent(pane)}/prompt`, { text })
    await until(() => asked().length > n, 40000, 100)
    await sleep(300)
    return rested(pane)
  }
  const start = async (kind, model, o = {}) => {
    const n = asked().length
    const out = await kit.api('/agents/launch', { kind, model, prompt: 'say hello', label: `${kind} here`, newSpace: 'Shop', ...o })
    if (o.prompt !== '') { await until(() => asked().length > n, 30000, 100); await sleep(400); await rested(out.paneId) }
    return out.paneId
  }
  const close = async (pane) => { const a = await agent(pane); if (a) await kit.api(`/tabs/${encodeURIComponent(a.tabId)}/close`, {}) }
  const screen = async (pane) => String((await kit.api(`/agents/${encodeURIComponent(pane)}/screen?lines=60`)).ansi || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
  return { ...kit, read, lines, project, agent, asked, started, rested, send, start, close, screen, key: (kind) => { const s = started(kind).at(-1); return s ? s.env.ANTHROPIC_AUTH_TOKEN || s.env.BRIDGE_LOCAL_KEY : null } }
}
// This computer's other addresses, for asking from one of them.
export const otherAddresses = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && !a.internal).map((a) => (a.family === 'IPv6' ? `[${a.address}]` : a.address)).filter((a) => !/^\[fe80/i.test(a))
export { IS_WIN }
