// ccusage, the program that reads Claude Code's and Codex's logs for their cost and tokens (offline,
// at Bridge AI's prices, prices.js, and its own for a model that isn't on them): Usage's daily bars
// (usage.js) and its totals (usagestats.js). It's Node.js code that starts a program of its own, so it
// runs on the Node.js Bridge AI itself is running on, and needs none on your PATH; in the app, held to
// the app's own files as the server is (paths.js OWN_NODE_FLAGS). A test puts another script in its place with BRIDGE_CCUSAGE.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NODE, ROOT, OWN_NODE_FLAGS, keepRootList, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { forCcusage } from './prices.js'
import * as failures from './failures.js'

const CLI = process.env.BRIDGE_CCUSAGE || path.join(ROOT, 'node_modules', 'ccusage', 'src', 'cli.js')

// ccusage didn't give its answer: it couldn't start (it isn't there, or its own program for this
// computer isn't), it took too long or stopped, or what it wrote isn't its JSON. Said in words, never
// the command it ran or what it wrote (they name your folders): the page says it couldn't read the
// usage just now, with Try again, and which of these it was behind Details (code); Usage Across
// Every Provider says it on the agent's line (said). Its codes go in the log, once a while.
const UNREAD = {
  usageNoStart: "the program that reads its logs couldn't start on this computer",
  usageSlow: 'reading its logs took too long, so it was stopped',
  usageStopped: 'the program that reads its logs stopped before it finished',
  usageUnreadable: "what was read from its logs couldn't be understood",
}
// What ccusage itself says when its own program isn't there or can't be run, and Node.js when ccusage isn't.
const NO_START = /Missing optional native package|does not provide a native binary|native binary is not executable|^spawn\b.*\b(ENOENT|EACCES)|Cannot find module/m
function unread(err, stderr = '') {
  const code = err instanceof SyntaxError ? 'usageUnreadable'
    : err?.killed && err.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'usageSlow'
      : err?.code === 'ENOENT' || err?.code === 126 || err?.code === 127 || NO_START.test(stderr) ? 'usageNoStart' : 'usageStopped'
  return Object.assign(new Error("Couldn't read your agents' usage just now."), { code, said: UNREAD[code], codes: failures.codesLine(failures.codes(err)) })
}
const told = new Map()
export function tell(e) {
  const line = `${e.code}${e.codes ? `: ${e.codes}` : ''}`
  if (Date.now() - (told.get(line) || 0) < 10 * 60e3) return
  told.set(line, Date.now())
  console.log(`Usage couldn't be read (${line})`)
}

// The prices it's given, in a file of its settings, written again only when they've changed. One that
// can't be written (a full disk) leaves it its own prices: the tokens are counted all the same.
function prices() {
  const file = dataFile('insights', 'ccusage.json')
  const want = JSON.stringify({ defaults: { pricingOverrides: forCcusage() } })
  try {
    let is = null
    try { is = fs.readFileSync(file, 'utf8') } catch { /* not written yet */ }
    if (is !== want) { ensureDir(path.dirname(file)); writeFileAtomic(file, want, { mode: 0o600 }) }
    return ['--config', file]
  } catch { return [] }
}

// Its answer to args, as JSON. quiet: nobody is waiting for it, so it runs at a low priority.
export function ccusage(args, quiet = false) {
  return new Promise((resolve, reject) => {
    keepRootList()
    const child = execFile(NODE.bin, [...OWN_NODE_FLAGS, CLI, ...args, '--json', '--offline', ...prices()], { env: { ...process.env, ...NODE.env }, timeout: 120000, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err && !stdout) return reject(unread(err, stderr))
      try { resolve(JSON.parse(stdout)) } catch (e) { reject(unread(e)) }
    })
    if (quiet) try { os.setPriority(child.pid, 10) } catch { /* it couldn't start, or it's done */ }
  })
}
