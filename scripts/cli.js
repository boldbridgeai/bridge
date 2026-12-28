#!/usr/bin/env node
// bridge-ai: Bridge AI from your terminal. Run `npm link` once in the repo to put it on your PATH.
//   bridge-ai start [dev|phone]     start the server (same as npm start)
//   bridge-ai stop [agents]         stop it (agents keep running; with "agents", them too)
//   bridge-ai open [--print]        open the app in your browser, let in (or print the one-time link)
//   bridge-ai list                  every agent and shell, numbered
//   bridge-ai attach [target]       work in an agent from this terminal; Ctrl+] to detach.
//                                   target: a number from `list`, a pane id (w1:p3), or a tab name.
//                                   No target: pick from a list.
// For a machine with no screen (a server, a Raspberry Pi, the Docker image), the phone setup too.
// These ask the running server, which does the work (server/relay.js), exactly as Settings does:
//   bridge-ai status                is it running, which agents, the relay and paired phones
//   bridge-ai relay setup           put your relay on Cloudflare with an API token
//                                   (--hosted: Bridge AI's relay instead, once it exists: server/hosted.js;
//                                   it needs your Bold Bridge account, signed in in Settings › Account & Backup › Account)
//   bridge-ai relay [update|forget] update the relay, or stop using it
//   bridge-ai pair                  pair a phone: QR code, link and code
//   bridge-ai pair --review         a code that lasts days and pairs several phones, for a computer
//                                   set up for others to try (BRIDGE_REVIEW_PAIRING=1; server/relay.js)
//   bridge-ai mcp                   Bridge AI as an MCP server on stdio, for another app (scripts/mcp.js)
//   bridge-ai tool list [--json]    Bridge AI's tools, for Terminal and scripts (toolCmd)
//   bridge-ai tool run <name> --in <file> [--out <folder>] [--opt k=v] [--json]
//   bridge-ai phones [keep|remove <name>]  paired phones, or keep (with no app here) or remove one
//   bridge-ai bots                  your bots (Bots, a beta feature) and whether each is connected
//   bridge-ai bots import <file>    a bot exported from Bridge AI on another computer
//   bridge-ai bots export <name> [file]   a bot as a file: instructions, memory and settings
//   bridge-ai bots connect <name>   where to connect it: its tokens are set only by you, on a phone
//                                   paired with this machine or in the app's window, never by a program
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { placeEn } from '../shared/places.js'
import { IS_WIN, IS_MAC } from '../server/paths.js'
import { hostedBase } from '../server/hosted.js'
import { accountsBase } from '../server/account.js'
// The running server's API, with its key from the data folder (localapi.js, shared with `mcp`).
import { api, BASE, wsHeaders } from './localapi.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIM = (s) => (process.stdout.isTTY ? `\x1b[2m${s}\x1b[0m` : s)

// Agents and plain shells, numbered the same way every time (by space, then tab).
async function targets() {
  const f = await api('/fleet')
  const panes = (await api('/panes')).panes || []
  const agentOf = new Map(f.agents.map((a) => [a.paneId, a]))
  return panes.map((p) => ({ ...p, a: agentOf.get(p.paneId) })).sort((x, y) => x.number - y.number)
    .map((p, i) => ({ n: i + 1, paneId: p.paneId, label: `${p.workspace} › ${p.a?.title || p.tab || 'shell'}`, kind: p.agent || 'shell', status: p.status || '', cwd: p.cwd, runtime: f.runtime }))
}
const status = (s) => ({ working: 'working', blocked: 'needs you', done: 'done', idle: 'idle' }[s] || '')

function printList(list) {
  if (!list.length) { console.log('Nothing running. Start an agent in the app, or: bridge-ai open'); return }
  for (const t of list) console.log(`${String(t.n).padStart(3)}  ${t.label}  ${DIM(`${t.kind}${t.status ? ` · ${status(t.status)}` : ''} · ${t.paneId}`)}`)
}

async function pick(list) {
  printList(list)
  if (!list.length) process.exit(0)
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  const ans = await new Promise((r) => rl.question('\nAttach to which? ', r))
  rl.close()
  return find(list, ans.trim())
}
function find(list, q) {
  if (!q) return null
  const n = Number(q)
  if (Number.isInteger(n) && list[n - 1]) return list[n - 1]
  const low = q.toLowerCase()
  return list.find((t) => t.paneId === q) || list.find((t) => t.label.toLowerCase().endsWith(low)) || list.find((t) => t.label.toLowerCase().includes(low)) || null
}

// Run by the app's "Open in your terminal app" (server/terminal.js gives BRIDGE_OPENED): it's told
// how this went, so it says "Opened" only once the agent shows here, and why not otherwise.
const OPENED = process.env.BRIDGE_OPENED || null
const tell = (state, error) => (!OPENED ? Promise.resolve()
  : Promise.race([api('/terminal/opened', { method: 'POST', body: { token: OPENED, state, ...(error ? { error } : {}) } }).catch(() => {}), new Promise((r) => setTimeout(r, 2000))]))
// eslint-disable-next-line no-control-regex
const plainText = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '')

async function attach(q) {
  await tell('started')
  const list = await targets()
  const t = q ? find(list, q) : await pick(list)
  if (!t) throw new Error(q ? `No agent or shell matches "${q}". Run: bridge-ai list` : 'Nothing picked.')
  const { runtime } = await api('/config')

  // herdr owns these panes: focus this one and open herdr itself, in the session Bridge AI uses.
  if (runtime?.name === 'herdr') {
    await api(`/agents/${encodeURIComponent(t.paneId)}/focus`, { method: 'POST' }).catch(() => {})
    const r = await new Promise((resolve) => {
      const c = spawn('herdr', runtime.session ? ['session', 'attach', runtime.session] : [], { stdio: 'inherit' })
      c.on('spawn', () => tell('attached'))
      c.on('error', (error) => resolve({ error }))
      c.on('exit', (status) => resolve({ status }))
    })
    if (r.error) throw new Error(`Couldn't start herdr: ${r.error.code === 'ENOENT' ? 'it isn\'t on this terminal\'s PATH' : r.error.message}`)
    process.exit(r.status ?? 0)
  }

  const { default: WebSocket } = await import('ws')
  const cols = process.stdout.columns || 120
  const rows = process.stdout.rows || 40
  const url = `${BASE.replace(/^http/, 'ws')}/api/panes/${encodeURIComponent(t.paneId)}/attach?cols=${cols}&rows=${rows}`
  console.log(DIM(`Attaching to ${t.label}. Ctrl+] to detach; the agent keeps running in Bridge AI.`))
  const ws = new WebSocket(url, { headers: wsHeaders() })
  let done = false
  let attached = false
  // code: 1 when it went wrong, so a window opened for this stays open to say why.
  const finish = async (msg, code = 0) => {
    if (done) return
    done = true
    if (process.stdin.isTTY) process.stdin.setRawMode(false)
    // Leave the terminal clean: main screen, cursor on, mouse and paste modes off.
    process.stdout.write('\x1b[0m\x1b[?1049l\x1b[?25h\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?2004l\x1b[?1l\r\n')
    console.log(msg)
    if (code && !attached) await tell('failed', plainText(msg))
    process.exit(code)
  }
  ws.on('open', () => {
    attached = true
    tell('attached')
    if (process.stdin.isTTY) process.stdin.setRawMode(true)
    process.stdin.resume()
    process.stdin.on('data', (buf) => {
      if (buf.includes(0x1d)) return finish(DIM(`Detached from ${t.label}.`)) // Ctrl+]
      ws.send(buf.toString('utf8'))
    })
    process.stdout.on('resize', () => ws.send(JSON.stringify({ type: 'resize', cols: process.stdout.columns, rows: process.stdout.rows })))
  })
  ws.on('message', (data) => {
    const s = data.toString('utf8')
    if (s.startsWith('{"type":')) {
      try {
        const m = JSON.parse(s)
        if (m.type === 'exit') return finish(DIM(`${t.label} ended.`))
        if (m.type === 'error') return finish(`Couldn't attach: ${m.message}`, 1)
      } catch { /* program output that happens to look like JSON */ }
    }
    process.stdout.write(s)
  })
  ws.on('close', () => finish(DIM('Connection closed.'), attached ? 0 : 1))
  ws.on('error', (e) => finish(`Couldn't attach: ${e.message}`, 1))
}

// ---------- status, relay and phones (for a machine with no screen) ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const flag = (args, name) => {
  const i = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return null
  return args[i].includes('=') ? args[i].split('=').slice(1).join('=') : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true)
}
const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  return !iso ? 'never' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`
}
const row = (label, text) => console.log(`  ${label.padEnd(8)}  ${text}`)

async function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  const ans = await new Promise((r) => rl.question(q, r))
  rl.close()
  return ans.trim()
}
// A secret typed without showing it, or piped in: printenv CLOUDFLARE_API_TOKEN | bridge-ai relay setup
async function secret(q) {
  if (!process.stdin.isTTY) {
    let s = ''
    for await (const chunk of process.stdin) s += chunk
    return s.trim()
  }
  process.stdout.write(q)
  process.stdin.setRawMode(true)
  process.stdin.resume()
  let s = ''
  return new Promise((resolve) => {
    const done = (v) => { process.stdin.setRawMode(false); process.stdin.pause(); process.stdin.off('data', on); process.stdout.write('\n'); resolve(v) }
    const on = (buf) => {
      for (const ch of buf.toString('utf8')) {
        if (ch === '\r' || ch === '\n') return done(s.trim())
        if (ch === '\x03') { process.stdout.write('\n'); process.exit(130) }
        if (ch === '\x7f' || ch === '\b') s = s.slice(0, -1)
        else if (ch >= ' ') s += ch
      }
    }
    process.stdin.on('data', on)
  })
}

function relayLine(r) {
  if (r.busy) return r.busy
  if (!r.configured) return 'not set up. Set it up with: bridge-ai relay setup'
  const update = r.needsUpdate ? DIM(' (an update is ready: bridge-ai relay update)') : r.hosted ? DIM(' (Bridge AI\'s relay)') : ''
  const at = r.limit && new Date(r.limit.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const limit = r.limit ? `\n            ${r.limit.why === 'day' ? `Today's allowance is used up; phones can connect again after ${at}.` : r.limit.why === 'all' ? `Bridge AI's relay has carried all it can today, for everyone on it; phones can connect again after ${at}.` : r.limit.text}` : ''
  return (r.online ? `online at ${r.url}${update}` : `offline${r.error ? `: ${r.error}` : ', connecting'} (${r.url})`) + limit
}
const slackSaid = (b) => (b.state === 'connected' ? `connected${b.team?.name ? ` to ${b.team.name}` : ''}` : b.state === 'no-tokens' ? 'not connected yet: bridge-ai bots connect' : `${b.state}${b.why ? `: ${b.why}` : ''}`)
// (A bot in Discord or Teams too: each one's connection, Slack's only where it's set up. Those are
// connected in Bots › Where It Answers.)
const PLATFORM = { slack: 'Slack', discord: 'Discord', teams: 'Microsoft Teams' }
const botLine = (b) => {
  const others = Object.entries(b.where || {}).filter(([k, x]) => k !== 'slack' && x.state && x.state !== 'no-tokens')
  const said = !others.length ? slackSaid(b) : [...(b.state !== 'no-tokens' ? [['slack', b]] : []), ...others].map(([k, x]) => `${PLATFORM[k]}: ${x.state === 'connected' ? 'connected' : `${x.state}${x.why ? `: ${x.why}` : ''}`}`).join('; ')
  return `${b.name}  ${DIM(said)}${b.waiting ? ` ${DIM(`(${b.waiting} waiting for you)`)}` : ''}`
}
// Bots on a machine with no screen (the Docker image): listed, brought in from a file exported on
// your computer, and sent out as one. A bot's tokens never go in its file, and aren't set from here:
// only you set them, on a phone paired with this machine or in Bridge AI's own window, so a program
// (an agent's, among them) can't point a bot at another workspace. Connect says where.
async function botsCmd(args) {
  const [sub, ...rest] = args
  const list = await api('/bots')
  const find = (name) => {
    const n = String(name || '').trim().toLowerCase()
    const b = list.bots.find((x) => x.name.toLowerCase() === n || x.id === n)
    if (!b) throw new Error(`No bot called ${name}. Your bots: ${list.bots.map((x) => x.name).join(', ') || 'none yet'}`)
    return b
  }
  if (!sub || sub === 'list') {
    if (!list.bots.length) return console.log('No bots yet. Make one in Bots, in the sidebar, or bring one in: bridge-ai bots import <file>')
    for (const b of list.bots) console.log(botLine(b))
    return
  }
  if (sub === 'import') {
    if (!rest[0]) throw new Error('Say which file: bridge-ai bots import atlas.bridge-bot.json')
    const bundle = JSON.parse(fs.readFileSync(rest[0], 'utf8'))
    const v = await api('/bots/import', { method: 'POST', body: { bundle } })
    console.log(`Brought in ${v.name}.`)
    for (const p of v.problems || []) console.log(`  ${p}`)
    console.log(`Connect its Slack app on your phone, paired with this machine: Bots › ${v.name}. (bridge-ai bots connect "${v.name}" says where.)`)
    return
  }
  if (sub === 'export') {
    const b = find(rest[0])
    const text = JSON.stringify(await api(`/bots/${b.id}/bundle`), null, 2)
    const to = rest[1] || `${b.name.replace(/[^\w.-]+/g, '-')}.bridge-bot.json`
    fs.writeFileSync(to, text)
    return console.log(`${b.name} is in ${to}: its instructions, memory and settings, not its tokens.`)
  }
  if (sub === 'connect') {
    const b = find(rest[0])
    // (Its tokens aren't asked for here, so none is typed or piped into a program at all.)
    if (b.state === 'connected') return console.log(`${b.name}: ${slackSaid(b)}.`)
    throw new Error(`Only you can set ${b.name}'s tokens: on a phone paired with this machine (bridge-ai pair), in Bots › ${b.name}, or in Bridge AI's own window on a computer. Not from a program like this one, so nothing on this machine can point ${b.name} at another workspace.`)
  }
  throw new Error(`Unknown: bridge-ai bots ${sub}. Try: list, import, export, connect`)
}
const phoneLine = (d) => `${d.name}${d.fresh ? ' (New)' : ''}  ${DIM(d.connected ? 'connected now' : `last seen ${ago(d.lastSeen)}`)}`

async function statusCmd() {
  const v = await api('/version')
  const [d, r, f] = await Promise.all([api('/diagnostics').catch(() => null), api('/relay').catch(() => null), api('/fleet').catch(() => null)])
  console.log(`Bridge AI ${v.version} is running at ${BASE}`)
  if (d) {
    row('Runs on', `${d.install}, ${d.system}, ${d.runtime} runtime, up ${d.uptimeMinutes} min`)
    row('Agents', d.agents.length ? d.agents.join(', ') : `none installed yet. Install one in ${placeEn('agents')}, or: npm install -g @anthropic-ai/claude-code`)
  }
  if (f) {
    const c = f.counts || {}
    const bits = [c.working && `${c.working} working`, c.blocked && `${c.blocked} need you`, c.done && `${c.done} done`, c.idle && `${c.idle} idle`].filter(Boolean)
    row('Running', f.agents.length ? `${f.agents.length} agent${f.agents.length === 1 ? '' : 's'}${bits.length ? ` (${bits.join(', ')})` : ''}` : 'no agents')
  }
  // Bots, when the beta feature is on: each one and its connection.
  const bots = await api('/bots').catch(() => null)
  if (bots?.bots?.length) row('Bots', bots.bots.map(botLine).join('\n            '))
  if (r) {
    row('Relay', relayLine(r))
    if (r.configured) row('Phones', r.devices.length ? r.devices.map(phoneLine).join('\n            ') : 'none paired yet. Pair one with: bridge-ai pair')
    if (r.review) row('Review code', `${r.review.code}, until ${new Date(r.review.expires).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}, ${r.review.uses} of ${r.review.max} phones paired (bridge-ai pair --review)`)
  }
}

const TOKEN_HELP = `Bridge AI puts a small relay on your own Cloudflare account (the free plan is plenty), so your
phone can reach this machine from anywhere. It needs a Cloudflare API token to do that:

  1. Open https://dash.cloudflare.com/profile/api-tokens and click Create Token.
  2. Use the "Edit Cloudflare Workers" template, or a custom token with only these two:
       Account › Workers Scripts › Edit
       Account › Account Settings › Read
     Under Account Resources, pick your account.
  3. Create it, copy it and paste it below.

Bridge AI keeps the token in its data folder (relay.json, readable only by you) to update the
relay after Bridge AI updates.
`

// Another relay is another address, and phones pair per address: say so, and ask first.
async function switching(before, to, args) {
  console.log(`This computer uses ${before.hosted ? 'Bridge AI\'s relay' : 'its own relay'} now (${before.url}). Moving to ${to} means pairing your phones again.`)
  if (flag(args, 'yes')) return
  if (!process.stdin.isTTY) throw new Error('Run it again with --yes to go ahead.')
  if (!/^y/i.test(await ask('Go ahead? (y/N) '))) process.exit(0)
}

// What only you may do, asked from this terminal with no app here (server/index.js onlyYou): as Bridge AI's
// own page asks it, and with the code Bridge AI shows where it runs, typed here, when it wants one.
let pass = null // what the last code gave: good for that one thing (a relay's account picked, asked again)
async function mine(p, opts) {
  try { return await api(p, { ...opts, page: true, pass }) } catch (e) {
    if (e.code !== 'terminalCode') throw e
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error(`${e.message} Run this in a terminal yourself to type it, or use Bridge AI's page (bridge-ai open).`)
    console.log(`\n${e.message}`)
    for (;;) {
      const code = await ask('Code: ')
      if (!code) throw new Error('No code typed, so nothing was changed.')
      try { pass = (await api('/terminal-code', { method: 'POST', body: { code, ask: e.ask }, page: true })).pass; break } catch (x) {
        if (x.code !== 'codeWrong') throw x.code === 'codeOver' ? new Error('That code is no longer good. Run this again for a new one, a minute after the last.') : x
        console.log(x.message)
      }
    }
    return api(p, { ...opts, page: true, pass })
  }
}
// Once this computer keeps a device, the relay it's reached by, and that device's place on it, are yours
// to change: in the app, or with no app here, in this terminal (mine). How to ask for it.
function relayYours(s, what) {
  if (!(s.devices || []).some((d) => !d.fresh)) return s.noApp ? mine : api
  const why = `${s.computer} keeps devices that reach it by its relay, so ${what}`
  if (!s.noApp) throw new Error(`${why} in the Bridge AI app on ${s.computer}: ${placeEn('phone')}.`)
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error(`${why} by running this in a terminal yourself, or on Bridge AI's page (bridge-ai open).`)
  return mine
}

// Bridge AI's relay: the server gets this computer an address on it, with your Bold Bridge account
// (signed in in Settings › Account & Backup › Account, and allowed the relay; if not, it says what's missing).
async function hostedSetup(args) {
  const before = await api('/relay')
  if (before.busy) throw new Error(`Bridge AI is busy with the relay: ${before.busy}`)
  if (!before.hostedAvailable) throw new Error('Bridge AI\'s relay isn\'t available. Put a relay on your own Cloudflare account instead: bridge-ai relay setup')
  if (before.configured && before.hosted) return console.log(`Relay: ${relayLine(before)}`)
  const call = relayYours(before, 'move it to another')
  if (before.configured) await switching(before, 'Bridge AI\'s relay', args)
  console.log(DIM('Setting up Bridge AI\'s relay...'))
  try {
    await call('/relay/deploy', { method: 'POST', body: { method: 'hosted' } })
  } catch (e) {
    // Full for now: the other ways, as Settings › Devices & Access › Phone offers them.
    const others = `\n\nOther ways to reach this computer from your phone:\n  bridge-ai relay setup     a relay on your own Cloudflare account (free)\n  bridge-ai start phone     through Tailscale, if it's on this computer and your phone`
    if (e.code === 'hostedFull' || e.code === 'accountStopped' || e.code === 'accountSuspended') e.message += others
    // No account signed in here, or it hasn't the relay yet: where to sign in or ask for it.
    else if (e.code === 'accountSignIn') e.message = `Sign in first. ${e.message}\nOpen Bridge AI (bridge-ai open), then ${placeEn('bold-bridge', { accounts: true })}; once your account has the relay, run this again.${others}`
    else if (/^account/.test(e.code || '')) e.message += `\nOpen Bridge AI (bridge-ai open), then ${placeEn('bold-bridge', { accounts: true })}.${others}`
    throw e
  }
  let s = await api('/relay')
  for (let i = 0; i < 15 && !s.online; i++) { await sleep(1000); s = await api('/relay') }
  console.log(`\nRelay: ${relayLine(s)}`)
  console.log(DIM('Bridge AI\'s relay passes your phone\'s connection on, end-to-end encrypted: it can\'t read it, but sees IP addresses, and when and how much. Your account has an allowance every 8 hours and each week.'))
  if (s.online) console.log('Next, pair your phone: bridge-ai pair')
}

// Deploy (or redeploy) the relay with an API token, showing what the server is doing meanwhile.
async function relaySetup(args) {
  if (flag(args, 'hosted')) return hostedSetup(args)
  const before = await api('/relay')
  if (before.busy) throw new Error(`Bridge AI is busy with the relay: ${before.busy}`)
  const call = relayYours(before, 'set it up again')
  if (before.configured && before.hosted) await switching(before, 'a relay on your own Cloudflare account', args)
  else if (before.configured) console.log(`Your relay is set up already (${before.url}). Deploying it again with this token.\n`)
  let token = typeof flag(args, 'token') === 'string' ? flag(args, 'token') : process.env.CLOUDFLARE_API_TOKEN || ''
  if (!token) {
    if (process.stdin.isTTY) console.log(TOKEN_HELP + (before.hostedAvailable && !before.hosted ? `\nNo Cloudflare account? ${DIM('bridge-ai relay setup --hosted')} uses Bridge AI's relay instead.\n` : ''))
    token = await secret('Cloudflare API token: ')
  }
  if (!token) throw new Error('No token given.')
  let account = typeof flag(args, 'account') === 'string' ? flag(args, 'account') : undefined
  for (;;) {
    let last = null
    const watch = setInterval(() => api('/relay').then((s) => { if (s.busy && s.busy !== last) console.log(DIM((last = s.busy))) }).catch(() => {}), 1000)
    let r
    try {
      r = await call('/relay/deploy', { method: 'POST', body: { method: 'token', token, account } })
    } catch (e) {
      // Cloudflare's own words can be terse ("Invalid request headers" for a token cut short).
      if (/^Cloudflare said no/.test(e.message) && !/permissions/.test(e.message)) e.message += '\nCheck that you copied the whole token, and that it has Account › Workers Scripts › Edit and Account › Account Settings › Read.'
      throw e
    } finally { clearInterval(watch) }
    if (!r.chooseAccount) break
    console.log('\nThis token can reach more than one Cloudflare account. Which one should the relay go on?')
    r.chooseAccount.forEach((a, i) => console.log(`${String(i + 1).padStart(3)}  ${a.name}  ${DIM(a.id)}`))
    if (!process.stdin.isTTY) throw new Error('Run it again with --account <id>.')
    const ans = await ask('\nAccount: ')
    account = (r.chooseAccount[Number(ans) - 1] || r.chooseAccount.find((a) => a.id === ans || a.name === ans))?.id
    if (!account) throw new Error('Nothing picked.')
  }
  let s = await api('/relay')
  for (let i = 0; i < 15 && !s.online; i++) { await sleep(1000); s = await api('/relay') }
  console.log(`\nRelay: ${relayLine(s)}`)
  if (s.online) console.log('Next, pair your phone: bridge-ai pair')
}

async function relayCmd(args) {
  const [sub = '', ...rest] = args
  if (sub === 'setup' || sub === 'deploy') return relaySetup(rest)
  if (sub === 'update') {
    console.log(DIM('Updating your relay...'))
    const r = await api('/relay/update', { method: 'POST' })
    return console.log(`Relay: ${relayLine(r)}`)
  }
  if (sub === 'forget') {
    const call = relayYours(await api('/relay'), 'stop using it')
    if (!flag(rest, 'yes')) {
      if (!process.stdin.isTTY) throw new Error('This forgets your relay and every paired phone, and gives this computer a new key. To move to another relay instead, run bridge-ai relay setup (with --hosted for Bridge AI\'s relay): your phones come along. Run it again with --yes to go ahead.')
      if (!/^y/i.test(await ask('Stop using the relay here, forget every paired phone and give this computer a new key? (Moving to another relay needs none of this: bridge-ai relay setup.) (y/N) '))) return
    }
    const was = await api('/relay')
    await call('/relay/forget', { method: 'POST' })
    return console.log(was.hosted ? 'Done. This computer\'s address on Bridge AI\'s relay is removed, paired phones are forgotten, and this computer has a new key. Your other computers stay linked.' : 'Done. The relay stays on your Cloudflare account (setting it up here again puts it back at the same address); Bridge AI signed out of Cloudflare, paired phones are forgotten, and this computer has a new key. Your other computers stay linked.')
  }
  if (sub && sub !== 'status') throw new Error(`Unknown: bridge-ai relay ${sub}. Try: setup, update, forget`)
  const r = await api('/relay')
  console.log(`Relay: ${relayLine(r)}`)
  if (r.configured) console.log(`Phones: ${r.devices.length ? r.devices.map((d) => d.name).join(', ') : 'none paired yet (bridge-ai pair)'}`)
}

// The code for people trying this computer (an app store's reviewers): its link, and its QR code
// as a picture to send them.
async function reviewPairCmd(args) {
  if (flag(args, 'stop')) {
    await api('/relay/pair', { method: 'POST', body: { review: { stop: true } } })
    return console.log('Stopped. The review code no longer works; the phones it paired stay until you remove them (bridge-ai phones).')
  }
  const r0 = await api('/relay')
  if (!r0.configured) throw new Error('Set up the relay first: bridge-ai relay setup')
  const days = flag(args, 'days')
  const uses = flag(args, 'uses')
  // --days and --uses on a code that works change that code (the QR code already sent stays good).
  const fresh = !!flag(args, 'new') || !r0.review
  const r = fresh || days || uses ? await api('/relay/pair', { method: 'POST', body: { review: { days: !days || days === true ? null : days, uses: !uses || uses === true ? null : uses, fresh } } }) : r0
  const p = r.review
  const { default: QRCode } = await import('qrcode')
  console.log(`${fresh ? 'A new review code' : 'The review code'} for ${r.computer}:\n\n${await QRCode.toString(p.link, { type: 'terminal', small: true })}`)
  console.log(`Link: ${p.link}`)
  console.log(`Code: ${p.code}`)
  console.log(`It works until ${new Date(p.expires).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}, for ${p.max - p.uses} more ${p.max - p.uses === 1 ? 'phone' : 'phones'} (${p.uses} paired so far).`)
  const png = flag(args, 'png')
  if (png) {
    const file = path.resolve(png === true ? 'bridge-ai-review-qr.png' : png)
    await QRCode.toFile(file, p.link, { type: 'png', width: 1024, margin: 4, errorCorrectionLevel: 'M' })
    console.log(`The QR code as a picture: ${file}`)
  }
  if (!r.online) console.log(`\nThe relay isn't connected right now (${r.error || 'connecting'}). Phones can pair once it is.`)
  console.log(DIM('\nAnyone with this code can use Bridge AI on this computer, its terminals included. Keep nothing of yours on it.\nbridge-ai pair --review --days 60 makes this one last 60 days from now (up to 90); --new makes another (this one stops working); --stop ends it.'))
}

async function pairCmd(args) {
  if (flag(args, 'review')) return reviewPairCmd(args)
  if (flag(args, 'stop')) {
    const s = await api('/relay/pair', { method: 'POST', body: { stop: true } })
    return console.log(s.noApp ? 'Stopped pairing. The code no longer works.' : 'Stopped pairing. A code from a terminal no longer works; one showing in the Bridge AI app is stopped there.')
  }
  const r0 = await api('/relay')
  if (!r0.configured) throw new Error('Set up the relay first: bridge-ai relay setup')
  if (!r0.online) console.log(`The relay isn't connected right now (${r0.error || 'connecting'}). The phone can pair once it is.\n`)
  const known = new Set(r0.devices.map((d) => d.id))
  const r = await api('/relay/pair', { method: 'POST' })
  const p = r.pairing
  const { default: QRCode } = await import('qrcode')
  const until = new Date(p.expires).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  console.log(`Scan this with your phone's camera:\n\n${await QRCode.toString(p.link, { type: 'terminal', small: true })}`)
  console.log(`Or open ${r.url} on your phone and type the code: ${p.code}`)
  console.log(DIM(`Link: ${p.link}`))
  console.log(DIM(`The code works until ${until}.`))
  if (flag(args, 'no-wait')) return
  console.log(`\nWaiting for your phone... ${DIM('(Ctrl+C stops waiting; the code keeps working)')}`)
  for (;;) {
    await sleep(2000)
    const s = await api(`/relay?asked=${encodeURIComponent(p.asked)}`)
    const added = s.devices.filter((d) => !known.has(d.id))
    if (added.length) {
      for (const d of added) { known.add(d.id); console.log(`Paired: ${d.name}.`); await keepAsk(s, d, { waiting: true }) }
      // (Another code, asked for elsewhere, paired it: this one still waits for yours.)
      if (s.pairing && !added.some((d) => d.askedBy === 'here')) continue
      console.log(`\nOn the phone, add it to the Home Screen (iPhone: Share › Add to Home Screen; Android: ⋮ › Install app),
open it from there and type the code again if it asks. Then turn on notifications in its
${placeEn('notifications')}.`)
      return
    }
    if (!s.pairing) throw new Error('The code expired or was used up. Run bridge-ai pair again.')
  }
}

// A phone that just paired is New until you keep it (server/index.js deviceYours): in the app's window,
// or with no app on this computer, on its own signed-in page, or here, asked in the terminal.
// waiting: by the pair that waits for its own code to be used.
async function keepAsk(r, d, { waiting = false } = {}) {
  if (!d.fresh) return
  if (waiting && d.askedBy !== 'here') console.log('It paired with a code that wasn\'t asked for here. Keep it only if you did this.')
  else if (d.askedBy === 'program') console.log('It paired with a code a terminal or a program asked for. Keep it only if you did this.')
  const what = `${d.name} is New: until you keep it, it can't see the screen or answer for you.`
  if (d.same) console.log(`Another device here is already called ${d.same}. If you didn't just pair this one, remove it: bridge-ai phones remove ${d.id}`)
  if (!r.noApp) return console.log(`${what} Keep it in the Bridge AI app on ${r.computer}, or on a phone it already keeps.`)
  if (!process.stdin.isTTY || !process.stdout.isTTY) return console.log(`${what} Keep it in a terminal, with bridge-ai phones keep ${d.id}, or on Bridge AI's page (bridge-ai open).`)
  console.log(what)
  if (!/^y/i.test(await ask(`Is ${d.name} yours? Keep it? (y/N) `))) return console.log(`Not kept. To keep it later: bridge-ai phones keep ${d.id}. To take it off: bridge-ai phones remove ${d.id}`)
  await api(`/relay/devices/${encodeURIComponent(d.id)}/keep`, { method: 'POST', page: true })
  console.log(`Kept: ${d.name}.`)
}

async function phonesCmd(args) {
  const [sub, ...rest] = args
  const r = await api('/relay')
  if (sub === 'remove' || sub === 'rm' || sub === 'keep') {
    const q = rest.join(' ').trim().toLowerCase()
    if (!q) throw new Error(`Which one? bridge-ai phones ${sub === 'keep' ? 'keep' : 'remove'} <name>`)
    const hits = r.devices.filter((d) => d.id.toLowerCase() === q || d.name.toLowerCase() === q)
    const d = hits.length ? hits : r.devices.filter((x) => x.name.toLowerCase().includes(q))
    if (d.length !== 1) throw new Error(d.length ? `More than one phone matches "${q}": ${d.map((x) => `${x.name} (${x.id})`).join(', ')}. Use its id.` : `No paired phone matches "${q}".`)
    if (sub === 'keep') return d[0].fresh ? keepAsk(r, d[0]) : console.log(`${d[0].name} is kept already.`)
    // (One that's kept is yours to remove, as the relay is. One that's New goes whoever says so.)
    const call = d[0].fresh ? api : relayYours(r, `remove ${d[0].name}`)
    await call(`/relay/devices/${encodeURIComponent(d[0].id)}`, { method: 'DELETE' })
    return console.log(`Removed ${d[0].name}. It can't reach this machine any more.`)
  }
  if (sub) throw new Error(`Unknown: bridge-ai phones ${sub}. Try: bridge-ai phones keep <name> or remove <name>`)
  if (!r.devices.length) return console.log(r.configured ? 'No phones paired yet. Pair one with: bridge-ai pair' : 'No relay yet. Set it up with: bridge-ai relay setup')
  for (const d of r.devices) console.log(`${phoneLine(d)}  ${DIM(d.id)}`)
}

// The update channel on this computer (server/updates.js), as Settings › About & Updates picks it:
// stable, early or nightly, or where it stands.
const CHANNELS = { stable: 'Stable', early: 'Early Access', nightly: 'Nightly' }
async function channelCmd(args) {
  const [sub] = args
  if (sub && !CHANNELS[sub]) throw new Error(`Unknown: bridge-ai channel ${sub}. Try: bridge-ai channel stable, early or nightly`)
  const u = sub ? await api('/updates/channel', { method: 'POST', body: { channel: sub } }) : await api('/updates')
  console.log(`${sub ? 'Now on' : 'On'} ${CHANNELS[u.channel] || u.channel}: Bridge AI ${u.current} here${u.available ? `; ${u.latest} is ready (About & Updates, or by itself while you're away)` : ''}.`)
  if (u.channel !== 'stable') console.log(DIM('Leaving keeps the version you have: Bridge AI stays on it until a regular release is newer.'))
  else if (!sub) console.log(DIM('bridge-ai channel early or nightly switches, on this computer.'))
}

// Nightly builds of main on this computer (server/updates.js, scripts/nightly.js): on, off, or
// where it stands.
async function nightlyCmd(args) {
  const [sub] = args
  if (sub && !['on', 'off'].includes(sub)) throw new Error(`Unknown: bridge-ai nightly ${sub}. Try: bridge-ai nightly on, or off`)
  const u = sub === 'on' ? await api('/updates/nightly', { method: 'POST', body: {} }) : sub === 'off' ? await api('/updates/nightly', { method: 'DELETE' }) : await api('/updates')
  if (u.nightly?.on) {
    console.log(`On Nightly: this computer gets a build of main each morning that main has changed. Bridge AI ${u.current} here${u.available ? `; ${u.latest} is ready (About & Updates, or by itself while you're away)` : ''}.`)
    return console.log(DIM('bridge-ai nightly off goes back to regular releases; the version here stays until one passes it.'))
  }
  console.log(sub === 'off' ? `Off: back to ${u.channel === 'early' ? 'Early Access' : 'regular releases'}. Bridge AI ${u.current} stays until a release passes it.` : `Not on Nightly (${u.channel === 'early' ? 'Early Access' : 'Stable'}). bridge-ai nightly on, on this computer, turns it on.`)
}

// ---------- Bridge AI's tools, in Terminal ----------
// The tools (server/tools/) from Terminal and scripts, asked of the running Bridge AI with its key, as
// `bridge-ai mcp` asks it: only the ones you let AI apps and Terminal run (Settings › MCP Servers ›
// Tools They Can Run; an AI agent in a terminal can run this too). list: each with what it takes and
// its options; run: one on files on this computer, what it makes beside them or in --out (never over
// a file, nor anywhere else), waited for, its progress said on a terminal; Ctrl+C stops it. `bridge-ai
// tool <name> …` is the same as `tool run <name> …`. --json: what a script reads, a failure too
// ({ ok: false, error, fix } on stdout). A failure says why and what would fix it, and exits 1 (2: not
// used right).
const TOOL_USE = 'Usage: bridge-ai tool list [--json]\n       bridge-ai tool run <name> --in <file> [--in <file>...] [--out <folder>] [--opt <name>=<value>...] [--json]'
const optWords = (o) => `${o.id}=${o.type === 'choice' ? o.choices.map(([v]) => v).join('|') : o.type === 'check' ? 'on|off' : `<${o.type === 'pages' ? 'pages' : o.type === 'number' ? 'number' : 'text'}>`}${o.default !== undefined && o.default !== '' ? ` (default ${o.default === true ? 'on' : o.default === false ? 'off' : o.default})` : ''}${o.required ? ' (needed)' : ''}`
const takesWords = (t) => `${t.files === 'join' ? (t.max && t.max === t.min ? `${t.min} files` : `${t.min || 1}+ files made into one`) : t.files === 'one' ? 'one file' : 'files, each on its own'}: ${t.takes?.includes('*') ? 'any file' : (t.takes || []).join(' ')}`
const OFF_WHERE = `${placeEn('mcp-server')} › Tools They Can Run`
const fromHome = (p) => path.resolve(String(p).replace(/^~(?=$|[\\/])/, os.homedir()))
async function toolCmd(args) {
  const json = args.includes('--json')
  if (!json) return toolDo(args, false).catch((e) => { throw e.fix && !e.message.includes(e.fix) ? new Error(`${e.message} ${e.fix}`) : e })
  // --json: a failure, as a script reads it, on stdout.
  try { await toolDo(args, true) } catch (e) {
    console.log(JSON.stringify({ ok: false, error: e.message, fix: e.fix || null }, null, 2))
    process.exit(e.usage ? 2 : 1)
  }
}
// Not used right: how to (exit 2).
function misuse(why, json) {
  if (json) throw Object.assign(new Error(why), { fix: TOOL_USE, usage: true })
  console.error(`${why}\n${TOOL_USE}`)
  process.exit(2)
}
async function toolDo(args, json) {
  const [first, ...more] = args
  if (first === 'help' || first === '--help' || first === '-h') return console.log(TOOL_USE)
  // `bridge-ai tool <name> …`: run, by its name.
  const [sub, ...rest] = first && !first.startsWith('--') && !['list', 'ls', 'run'].includes(first) ? ['run', first, ...more] : [first, ...more]
  if (!sub || sub === 'list' || sub === 'ls' || sub === '--json') {
    const { tools } = await api('/tools/apps')
    if (json) return console.log(JSON.stringify(tools.map((t) => ({ id: t.id, name: t.name, about: t.about, on: t.on, files: t.files, takes: t.takes, min: t.min, max: t.max, options: t.opts.filter((o) => o.type !== 'password').map((o) => ({ id: o.id, type: o.type, ...(o.choices ? { choices: o.choices.map(([v]) => v) } : {}), ...(o.default !== undefined ? { default: o.default } : {}), ...(o.required ? { required: true } : {}) })), ...(t.touches ? { touches: t.touches } : {}) })), null, 2))
    const on = tools.filter((t) => t.on)
    if (!on.length) console.log(`No tools for Terminal: each is turned off in ${OFF_WHERE}.`)
    for (const t of on) console.log(`${t.id.padEnd(16)}${t.name}. ${t.about}\n${' '.repeat(16)}${DIM(`takes ${takesWords(t)}${t.opts.length ? `\n${' '.repeat(16)}--opt ${t.opts.map(optWords).join('  --opt ')}` : ''}`)}`)
    const off = tools.filter((t) => !t.on)
    if (off.length) console.log(DIM(`\nTurned off for AI apps and Terminal: ${off.map((t) => t.id).join(', ')} (${OFF_WHERE}).`))
    if (on.length) console.log(DIM('\nRun one: bridge-ai tool run pdf-compress --in report.pdf --opt level=small'))
    return
  }
  if (sub !== 'run') return misuse(`Unknown: ${sub}.`, json)
  const ins = []
  const opts = {}
  let out = null
  let name = null
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    const val = () => { const v = a.includes('=') ? a.slice(a.indexOf('=') + 1) : rest[++i]; if (v == null || v === '') misuse(`${a.split('=')[0]} needs a value.`, json); return v }
    if (a === '--json') continue
    if (a === '--in' || a.startsWith('--in=')) ins.push(fromHome(val()))
    else if (a === '--out' || a.startsWith('--out=')) out = fromHome(val())
    else if (a === '--opt' || a.startsWith('--opt=')) {
      const kv = val()
      const at = kv.indexOf('=')
      if (at < 1) misuse('--opt takes <name>=<value>, like --opt level=small.', json)
      const v = kv.slice(at + 1)
      opts[kv.slice(0, at)] = /^(on|true|yes)$/i.test(v) ? true : /^(off|false|no)$/i.test(v) ? false : v
    } else if (a.startsWith('--')) misuse(`Unknown: ${a}.`, json)
    else if (!name) name = a
    else ins.push(fromHome(a))
  }
  if (!name) return misuse('Which tool? bridge-ai tool list says which there are.', json)
  const { tools } = await api('/tools/apps')
  const t = tools.find((x) => x.id === name || x.name.toLowerCase() === name.toLowerCase())
  if (!t) throw Object.assign(new Error(`There's no tool called ${name} for Terminal.`), { fix: 'bridge-ai tool list says which there are.' })
  if (!t.on) throw Object.assign(new Error(`${t.name} is turned off for AI apps and Terminal.`), { fix: `You can turn it on in Bridge AI: ${OFF_WHERE}.` })
  if (!ins.length) return misuse('Give the files: --in <file>, once for each.', json)
  let j
  try { j = await api('/tools/run', { method: 'POST', body: { tool: t.id, inputs: ins.map((file) => ({ file })), opts, door: 'cli', out, wait: 2000 } }) } catch (e) { throw json ? e : new Error(`${e.message}${e.fix ? ` ${e.fix}` : ''}`) }
  // Ctrl+C: the job stops too, leaving nothing made.
  const stop = () => { api(`/tools/jobs/${j.id}/stop`, { method: 'POST' }).catch(() => {}).finally(() => { if (process.stderr.isTTY) process.stderr.write('\n'); console.error(`Stopped ${t.name}. Nothing was made.`); process.exit(130) }) }
  process.once('SIGINT', stop)
  const tty = process.stderr.isTTY && !json
  while (j.state === 'running') {
    if (tty) { const f = j.fraction != null ? j.fraction : j.total > 1 ? j.done / j.total : null; process.stderr.write(`\r${t.name}: ${f == null ? 'working…' : `${Math.round(f * 100)}%`}   `) }
    j = await api(`/tools/jobs/${j.id}?wait=1`)
  }
  process.removeListener('SIGINT', stop)
  if (tty) process.stderr.write('\r\x1b[K')
  if (json) {
    console.log(JSON.stringify({ ok: j.state === 'done', tool: j.tool, state: j.state, made: j.outputs.map((o) => ({ name: o.name, path: o.full, size: o.size, folder: !!o.folder })), notes: j.notes, ...(j.text ? { text: j.text } : {}), ...(j.data ? { found: j.data } : {}), ...(j.error ? { error: j.error.why, fix: j.error.fix } : {}) }, null, 2))
    if (j.state !== 'done') process.exit(1)
    return
  }
  if (j.state !== 'done') throw new Error(j.state === 'stopped' ? `${t.name} was stopped. Nothing was made.` : `${t.name} didn't finish: ${j.error?.why || j.state}${j.error?.fix ? ` ${j.error.fix}` : ''}`)
  for (const o of j.outputs) console.log(`Made ${o.folder ? 'the folder ' : ''}${o.full}`)
  for (const n of j.notes) console.log(n)
  if (j.text && !j.outputs.length) console.log(j.text)
  if (!j.outputs.length && !j.notes.length && !j.text) console.log(`${t.name} made nothing new.`)
}

function openUrl(url) {
  const [cmd, args] = IS_MAC ? ['open', [url]] : IS_WIN ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]]
  return new Promise((resolve) => {
    const c = spawn(cmd, args, { stdio: 'ignore', detached: true })
    c.on('error', () => resolve(false))
    c.on('spawn', () => { c.unref(); resolve(true) })
  })
}
// Open the app in the browser, let in: a one-time link from the server (server/apiauth.js), good
// for two minutes; printed too, for a computer with no browser to open it in (--print: only that).
async function openCmd(args) {
  const { url } = await api('/browser-link', { method: 'POST', body: {} })
  if (!flag(args, 'print') && await openUrl(url)) return console.log(`Opened Bridge AI in your browser. ${DIM(`(If it didn't open: ${url}, which works once, in the next two minutes.)`)}`)
  console.log(`Open this in a browser on this computer, within two minutes (it works once):\n${url}`)
}

// AI File Map from the terminal: find locally indexed files by name, content, person/customer, or meeting.
async function filesCmd(args) {
  const [sub = 'status', ...rest] = args
  const asJson = rest.includes('--json')
  if (sub === 'status') {
    const st = await api('/filemap/status')
    if (asJson) return console.log(JSON.stringify(st, null, 2))
    if (!st.folders?.length) return console.log('AI File Map has no indexed folders yet. Add folders in Bridge AI (⌘K › Manage AI File Map).')
    console.log(`AI File Map: ${st.fileCount} files indexed across ${st.folders.length} folder${st.folders.length === 1 ? '' : 's'}${st.lastIndexedAt ? ` (updated ${ago(st.lastIndexedAt)})` : ''}.`)
    for (const f of st.folders) console.log(`  [${f.source}] ${f.displayPath}  ${DIM(`(${f.fileCount} files)`)}`)
    return
  }
  if (sub === 'reindex') {
    const wait = rest.includes('--wait')
    const st = await api('/filemap/reindex', { method: 'POST', body: { wait } })
    if (asJson) return console.log(JSON.stringify(st, null, 2))
    return console.log(wait ? `Re-indexed ${st.fileCount} files across ${st.folders?.length || 0} folders.` : 'Started AI File Map refresh in the background.')
  }
  if (sub !== 'find') throw new Error('Usage: bridge-ai files find <query> [--entity <name>] [--meeting <id>] [--limit <n>] [--json]\n       bridge-ai files status [--json]\n       bridge-ai files reindex [--wait]')
  const entity = flag(rest, 'entity')
  const meetingId = flag(rest, 'meeting')
  const limit = flag(rest, 'limit')
  const folder = flag(rest, 'folder')
  const terms = []
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (a === '--json') continue
    if (['--entity', '--meeting', '--limit', '--folder'].includes(a)) { i++; continue }
    if (/^--(entity|meeting|limit|folder)=/.test(a)) continue
    terms.push(a)
  }
  const q = terms.join(' ').trim()
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (entity && typeof entity === 'string') params.set('entity', entity)
  if (meetingId && typeof meetingId === 'string') params.set('meetingId', meetingId)
  if (folder && typeof folder === 'string') params.set('folder', folder)
  if (limit && typeof limit === 'string') params.set('limit', limit)
  const r = await api(`/filemap/search?${params.toString()}`)
  if (asJson) return console.log(JSON.stringify(r, null, 2))
  if (!r.configured) return console.log('AI File Map has no indexed folders yet. Add folders in Bridge AI (⌘K › Manage AI File Map).')
  if (!r.results?.length) return console.log(`No indexed files match${q ? ` "${q}"` : ''}.`)
  for (const it of r.results) {
    console.log(`${it.name}  ${DIM(`[${it.source}]`)}`)
    console.log(`  ${it.path}`)
    const detail = [it.why, it.entities?.length ? `entities: ${it.entities.slice(0, 4).join(', ')}` : ''].filter(Boolean).join(' · ')
    if (detail) console.log(`  ${DIM(detail)}`)
    if (it.snippet) console.log(`  ${it.snippet}`)
  }
}

const [cmd = 'help', ...args] = process.argv.slice(2)
const run = {
  start: () => { spawn(process.execPath, [path.join(HERE, 'start.js'), ...args], { stdio: 'inherit' }).on('exit', (c) => process.exit(c ?? 0)) },
  stop: () => { spawn(process.execPath, [path.join(HERE, 'stop.js'), ...args], { stdio: 'inherit' }).on('exit', (c) => process.exit(c ?? 0)) },
  open: () => openCmd(args),
  list: async () => printList(await targets()),
  ls: async () => printList(await targets()),
  attach: () => attach(args.join(' ').trim()),
  a: () => attach(args.join(' ').trim()),
  // A window the app opened runs this first (a herdr session's): it's open.
  opened: () => tell('attached'),
  status: () => statusCmd(),
  files: () => filesCmd(args),
  // Bridge AI as an MCP server for another app (Claude Code, Claude Desktop, Cursor, Codex), on
  // stdin and stdout: that app runs this (Settings › Agents & Models › MCP Servers adds it).
  mcp: async () => { const { serve } = await import('./mcp.js'); await serve() },
  tool: () => toolCmd(args),
  tools: () => toolCmd(args),
  relay: () => relayCmd(args),
  bots: () => botsCmd(args),
  pair: () => pairCmd(args),
  phones: () => phonesCmd(args),
  channel: () => channelCmd(args),
  nightly: () => nightlyCmd(args),
  help: () => console.log(`bridge-ai: Bridge AI from your terminal

  bridge-ai start [dev|phone]   start the server
  bridge-ai stop [agents]       stop it; agents keep running unless you add "agents"
  bridge-ai open [--print]      open the app in your browser (${BASE}), let in with a one-time link
  bridge-ai list                every agent and shell, numbered
  bridge-ai attach [target]     work in an agent from this terminal (Ctrl+] detaches)
                                target: a number from list, a pane id like w1:p3, or a tab name

  bridge-ai status              is it running, which agents, the relay and paired phones
  bridge-ai files find <query> [--entity <name>] [--meeting <id>] [--json]
                                search locally indexed work files in AI File Map
  bridge-ai files status [--json]  show indexed folders and file count in AI File Map
  bridge-ai mcp                 Bridge AI as an MCP server, on stdin and stdout, for Claude Code,
                                Claude Desktop, Cursor or Codex (${placeEn('mcp')} adds it)
  bridge-ai tool list [--json]  Bridge AI's tools you let AI apps and Terminal run, with their options
  bridge-ai tool run <name> --in <file> [--in <file>...] [--out <folder>] [--opt <name>=<value>...] [--json]
                                run one on files here: new files beside them (or in --out), never
                                over one; it waits, and says what it made or why it couldn't
                                (bridge-ai tool <name> … is the same; with --json a failure is JSON too)
  bridge-ai relay setup         put your phone relay on Cloudflare with an API token
                                (asks for it, or reads CLOUDFLARE_API_TOKEN or stdin)${hostedBase() && accountsBase() ? `
  bridge-ai relay setup --hosted  use Bridge AI's relay instead, with your Bold Bridge account
                                (sign in first: ${placeEn('bold-bridge', { accounts: true })})` : ''}
  bridge-ai relay [update|forget]  update the relay, or stop using it
  bridge-ai pair [--stop]       pair a phone: shows a QR code, the link and the code
  bridge-ai pair --review [--days 14] [--uses 25] [--png file] [--new] [--stop]
                                a code that lasts, for a computer set up for others to try
                                (it must run with BRIDGE_REVIEW_PAIRING=1)
  bridge-ai phones [remove <name>]  paired phones, or remove one
  bridge-ai bots [list]         your bots (Bots, a beta feature) and whether each is connected
  bridge-ai bots import <file>  a bot exported on another computer (instructions, memory, settings)
  bridge-ai bots export <name> [file]  a bot as a file, never with its tokens
  bridge-ai bots connect <name> where to set its tokens: on your paired phone, never here
  bridge-ai channel [stable|early|nightly]  this computer's update channel: regular releases,
                                betas before everyone else, or a build of main each day it changes
  bridge-ai nightly [on|off]    nightly builds of main on this computer, for trying what's next`),
}
const fn = run[cmd]
if (!fn) { console.error(`Unknown command: ${cmd}`); run.help(); process.exit(2) }
Promise.resolve().then(fn).catch(async (e) => { console.error(e.message); await tell('failed', e.message); process.exit(1) })
