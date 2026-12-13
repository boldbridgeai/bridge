// Bridge AI on this Mac beyond its own windows (Settings › You › On This Mac): opening your PDFs.
// Finder's Open With › Bridge AI and a PDF dropped on the Dock icon open it in Studio (the desktop
// app's open-file, desktop/main.js), always; and only when you choose it here or on your phone,
// Bridge AI is the app that opens every PDF you double-click, with the app before it back as you
// turn it off. Nothing changes as Bridge AI is installed or opened: macOS's own Open With lists it
// (its Info.plist), and that's all until you pick it.
//
// Which app opens PDFs is macOS's own answer each time (native/bridgetools viewer, LaunchServices),
// never a setting kept here that could be out of date: you may pick another in Finder's Get Info
// since. What's kept (pdf-app.json in the data folder) is only the app that opened them before
// Bridge AI did, to put back.
//
// configure({ data, helper, app }): the data folder; the tools' helper (native/bridgetools, a Mac's
// only: null where there's none); the Bridge AI app this server belongs to (its .app, null when it
// runs from Bridge AI's code, where there's no app for macOS to open PDFs with).
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const IS_MAC = process.platform === 'darwin'
const PREVIEW = '/System/Applications/Preview.app'
let deps = { data: null, helper: () => null, app: () => null }
export function configure(d) { deps = { ...deps, ...d } }

// The Bridge AI app this server runs in: the outermost .app around the Node it runs on (the app's
// own Helper, inside it). A test's stand-in app instead (BRIDGE_TEST_APP).
export function appOf(execPath = process.execPath, electron = !!process.versions.electron) {
  if (process.env.BRIDGE_TEST_APP) return process.env.BRIDGE_TEST_APP
  if (!IS_MAC || !electron) return null
  return /^(.+?\.app)\/Contents\//.exec(execPath)?.[1] || null
}
const idOf = (app) => {
  try { return /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8'))?.[1] || null } catch { return null }
}

// The helper, asked: its JSON, or its one plain sentence as the error.
function ask(args) {
  return new Promise((resolve, reject) => {
    const bin = deps.helper?.()
    if (!bin) { reject(new Error('This Mac\'s helper for Bridge AI\'s tools isn\'t here.')); return }
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    const timer = setTimeout(() => p.kill(), 30_000)
    p.stdout.on('data', (b) => { out += b })
    p.stderr.on('data', (b) => { err = (err + b).slice(-2000) })
    p.on('error', (e) => { clearTimeout(timer); reject(new Error(e.code === 'ENOENT' ? 'This Mac\'s helper for Bridge AI\'s tools isn\'t here.' : e.message)) })
    p.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) { reject(new Error(err.trim().split('\n').pop() || 'macOS didn\'t answer.')); return }
      try { resolve(JSON.parse(out)) } catch { reject(new Error('macOS didn\'t answer.')) }
    })
  })
}
const keptFile = () => path.join(deps.data, 'pdf-app.json')
const kept = () => { try { return JSON.parse(fs.readFileSync(keptFile(), 'utf8')) } catch { return null } }
const keep = (v) => { try { if (v) fs.writeFileSync(keptFile(), JSON.stringify(v)); else fs.rmSync(keptFile(), { force: true }) } catch { /* a read-only data folder: nothing to put back, Preview then */ } }
const named = (v) => (v?.app ? { name: v.name || path.basename(v.app, '.app') } : null)
let lastError = null

// { mac, pdf: { can, why, on, now: { name } | null, was: { name } | null, error } }: whether this
// computer has it at all (a Mac), whether it can be turned on here and why not, whether Bridge AI
// opens PDFs now, the app that does, the one to put back, and why the last change didn't happen.
export async function status() {
  if (!IS_MAC) return { mac: false, pdf: null }
  const app = deps.app?.()
  const why = !app ? 'Opening PDFs is for the Bridge AI app: this is Bridge AI run from its code.' : !deps.helper?.() ? 'This Mac\'s helper for Bridge AI\'s tools isn\'t here, so macOS can\'t be asked.' : null
  if (why) return { mac: true, pdf: { can: false, why, on: false, now: null, was: null, error: null } }
  let now = null
  try { now = await ask(['viewer', 'get']) } catch (e) { return { mac: true, pdf: { can: false, why: e.message, on: false, now: null, was: null, error: null } } }
  const mine = idOf(app)
  const on = !!now?.app && (now.app === app || (!!mine && now.id === mine))
  // Bridge AI isn't the one any more (another picked in Finder since): nothing to put back.
  if (!on && kept()) keep(null)
  return { mac: true, pdf: { can: true, why: null, on, now: named(now), was: on ? named(kept()) : null, error: lastError } }
}

// Turned on: the app that opens PDFs now is kept, then Bridge AI made the one. Turned off: the one
// kept put back (Preview when it's gone, or none was kept), only while Bridge AI is still the one.
export async function setPdf(on) {
  const st = await status()
  if (!st.mac) throw Object.assign(new Error('Opening PDFs in Bridge AI is for a Mac.'), { status: 400 })
  if (!st.pdf.can) throw Object.assign(new Error(st.pdf.why), { status: 409 })
  lastError = null
  try {
    if (on && !st.pdf.on) {
      const before = await ask(['viewer', 'get'])
      if (before?.app) keep({ app: before.app, id: before.id || null, name: before.name || null })
      await ask(['viewer', 'set', deps.app()])
    } else if (!on && st.pdf.on) {
      const back = kept()?.app
      await ask(['viewer', 'set', back && fs.existsSync(back) && back !== deps.app() ? back : PREVIEW])
      keep(null)
    }
  } catch (e) {
    lastError = e.message
    if (on) keep(null)
  }
  return status()
}
