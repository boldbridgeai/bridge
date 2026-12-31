// What the suites about forgetting share (bots-forget-busy, bots-forget-copies): a kit with a bot, a
// stand-in Slack and both stand-in agents, and a search of every file Bridge AI keeps for a word.
import fs from 'node:fs'
import path from 'node:path'
import { until, sleep, TEST } from './harness.mjs'
import { botKit, M } from './bots.mjs'

// Every file under a folder with the word in it, or in its name (read whole, whatever it is).
export const search = (word, dir) => {
  const out = []
  const walk = (d) => {
    let list = []
    try { list = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const x of list) {
      const f = path.join(d, x.name)
      if (x.name.includes(word)) out.push(path.relative(dir, f).split(path.sep).join('/'))
      else if (x.isFile()) { try { if (fs.readFileSync(f).includes(word)) out.push(path.relative(dir, f).split(path.sep).join('/')) } catch { /* gone meanwhile */ } }
      if (x.isDirectory()) walk(f)
    }
  }
  walk(dir)
  return out
}
export const SET = { answerIn: 'thread', askers: [{ id: 'U0DANA', name: 'Dana' }, { id: 'U0SAM', name: 'Sam' }], readsFrom: ['~/notes'], auto: true, trustYou: true, memory: 'auto' }

// A bot, Helpdesk (b1), connected, with Dana and Sam as the ones who may ask it. set: its settings
// besides. The stand-in Codex takes as long over an answer as [work <s>] says, as Claude Code's does.
export async function forgetKit(name, { set = {}, env = {} } = {}) {
  const k = await botKit(name, { folders: ['notes'], env })
  const { kit, slack } = k
  const one = 'turn = setTimeout(() => ended(m), 1500) }'
  const codex = fs.readFileSync(path.join(TEST, 'stand-ins', 'codex.cjs'), 'utf8')
  if (!codex.includes(one)) throw new Error('The stand-in Codex takes its turns another way now')
  kit.program('codex', codex.replace(one, "turn = setTimeout(() => ended(m), /\\[work (\\d+)\\]/.test(opening) ? Number(/\\[work (\\d+)\\]/.exec(opening)[1]) * 1000 : 1500) }"))
  fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
  fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'x', access_token: 'x' } }))
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const bot = async (label, n, more = {}) => {
    const { id } = await kit.api('/bots', { name: label })
    await kit.app(`/bots/${id}/tokens`, { appToken: n === 1 ? 'xapp-test' : 'xapp-two', botToken: n === 1 ? 'xoxb-test' : 'xoxb-two' })
    await kit.app(`/bots/${id}/settings`, { ...SET, ...more })
    await k.connected(id)
    return id
  }
  await bot('Helpdesk', 1, set)
  const D = kit.data
  const find = (w) => search(w, D)
  // None of these words in any file (one being written now is looked at again), or where they are.
  const none = async (words, ms = 8000) => {
    const at = () => Object.fromEntries(words.map((w) => [w, find(w)]).filter(([, l]) => l.length))
    return (await until(() => !Object.keys(at()).length, ms)) ? null : at()
  }
  const inThread = async (ts, by) => (await k.posted()).filter((x) => x.thread_ts === ts && (!by || x.app === by))
  // (An answer shows in Slack as it's written: said once it's all there.)
  const whole = async (x) => !x?.streamed || !!(await slack.state()).streams.find((s) => s.app === x.app && s.ts === x.ts)?.stopped
  // Asked: { ts (its thread), at (its own), said: the first thing said there after, unless wait is 0 }.
  const ask = async (user, text, { thread = null, wait = 40000, ...o } = {}) => {
    const n = thread ? (await inThread(thread)).length : 0
    const a = await slack.ask({ user, text, ...(thread ? { thread } : {}), ...o })
    const ts = thread || a.ts
    return { ts, at: a.ts, said: wait ? await until(async () => { const l = await inThread(ts); return l.length > n && (await whole(l.at(-1))) ? l.at(-1).text : null }, wait) : null }
  }
  const forgetMe = async (o) => (await ask('U0DANA', `${M} !forget me`, { wait: 90000, ...o })).said || ''
  const events = (id = 'b1') => { const dir = path.join(D, 'bots', id, 'trace'); try { return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))) } catch { return [] } }
  const json = (...f) => { try { return JSON.parse(fs.readFileSync(path.join(D, ...f), 'utf8')) } catch { return null } }
  // Its answer to the question asked at ts is under way.
  const started = (ts, id = 'b1') => until(() => events(id).some((e) => e.type === 'run.started' && e.ts === ts), 25000)
  const stop = async () => { await kit.stop(); await slack.stop() }
  return { ...k, api: kit.api, app: kit.app, D, bot, find, none, inThread, ask, forgetMe, events, json, started, stop, sleep }
}
