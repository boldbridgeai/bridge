// Loaded into a test's server (NODE_OPTIONS=--import, perf.mjs): counts how often the process wakes
// to run something, timers by themselves, and its own CPU, written to BRIDGE_WAKES_FILE when it's sent
// SIGUSR2 (not on Windows): { timers, all, cpu }. A server that does nothing has little to wake for.
import { createHook } from 'node:async_hooks'
import fs from 'node:fs'

const timeouts = new Set()
let timers = 0
let all = 0
createHook({
  init(id, type) { if (type === 'Timeout') timeouts.add(id) },
  before(id) { all++; if (timeouts.has(id)) timers++ },
  destroy(id) { timeouts.delete(id) },
}).enable()
const out = process.env.BRIDGE_WAKES_FILE
if (out && process.platform !== 'win32') process.on('SIGUSR2', () => { try { fs.writeFileSync(out, JSON.stringify({ timers, all, cpu: process.cpuUsage() })) } catch { /* its folder gone */ } })
