// Mouse and keyboard from another of your devices (Remote Screen and Preview, server/remote.js), and
// the clipboard both ways. What presses them is what "Where I'm typing" already uses where it can
// (desktop/dictation.js), so nothing new is installed:
//   a Mac          native/bridgekeys control: CGEvents, which need Accessibility, the same
//                  permission pasting where you're typing needs (asked when you turn control on,
//                  never before). It also watches for someone at this Mac (a listen-only event tap,
//                  which Accessibility covers), so remote input waits while they use it. In the Mac
//                  app it runs as Bridge AI Screen's (screenhelper.js), which holds Accessibility;
//                  Bridge AI, which agents run as, doesn't.
//   Windows        SendInput, from a small PowerShell helper (Windows' own; nothing to install). It
//                  watches the same way, with low-level hooks that tell injected input from a
//                  person's. uiohook-napi, which pastes there, presses keys only, not the mouse.
//   Linux (X11)    xdotool, when it's installed (it says so when it isn't); someone moving the mouse
//                  is seen by where the pointer is.
//   Wayland        not available: it lets no app move the pointer or press keys for others.
// Each helper gets one line of JSON per action: { t: 'move', x, y } (a point on the whole desktop),
// { t: 'down'|'up', b, x, y }, { t: 'wheel', dx, dy }, { t: 'key', k, down } (that system's key code),
// { t: 'text', s }; and says { ready: true, watch } or { error }, then { local: <ms> } whenever someone
// at the computer moves the mouse or presses a key. watch: false when it can't see them (its watch
// didn't start), so nothing waits for them: an agent given the screen (@screen) is pressed nothing
// for then (remote.js). Only what the person's own mouse and keyboard do counts as them: on a Mac
// events from the hardware (no program posted them), on Windows input that isn't injected; X11 sees
// only where the pointer is, so any program moving it counts too.
//
// Tests stand in for all of it: BRIDGE_TEST_INPUT=<file> writes each action there as a line of JSON
// (touching <file>.local is someone at the computer; <file>.noax there is Accessibility off for the
// helper), BRIDGE_TEST_CLIPBOARD=<file> is the clipboard.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, execFile } from 'node:child_process'
import { IS_MAC, IS_WIN, screenTool } from './paths.js'
import { which } from './agents.js'
import { keyFor, WIN_EXTENDED, MODIFIERS } from '../shared/remote.js'
import { spawnTool, execTool, via as screenVia, NOT_CONNECTED } from './screenhelper.js'

const TEST_INPUT = process.env.BRIDGE_TEST_INPUT || ''
const TEST_CLIP = process.env.BRIDGE_TEST_CLIPBOARD || ''
const HELPER = process.env.BRIDGE_KEYS || screenTool('bridgekeys')
const wayland = () => !!process.env.WAYLAND_DISPLAY && process.env.XDG_SESSION_TYPE !== 'x11'
const x11 = () => !!process.env.DISPLAY

// ---------- what can work here ----------
// { can, via, why, asks } now, and allowed (whether the system lets it press keys) when it asks.
// later: it can't now, but can once something outside the build changes (the app connecting).
let xdotool = null
const findXdotool = async () => (xdotool ??= !!(await which('xdotool').catch(() => null)))
let access = { at: 0, allowed: null }
export async function status({ fresh = false } = {}) {
  if (TEST_INPUT) return { can: true, via: 'test', allowed: !fs.existsSync(`${TEST_INPUT}.noax`) }
  if (IS_MAC) {
    if (!fs.existsSync(HELPER)) return { can: false, via: 'bridgekeys', why: "bridgekeys isn't in this build (it needs Xcode's command line tools)" }
    // (Bridge AI Screen not connected: the app starts it, so it's said as what's needed, not never.)
    if (screenVia() === 'none') return { can: false, via: 'bridgekeys', why: NOT_CONNECTED, later: true }
    // (Asked of Bridge AI Screen, which can take a while to answer: what's waited for is at most a
    // second and a half, unless fresh, and what it said last stands meanwhile. The @screen row
    // waited for it as the message box's menu opened, which showed only files until then.)
    if (fresh || Date.now() - access.at > 10000) {
      const asking = access.asking || askHelper(['control-access']).then((j) => !!j?.allowed, () => null).then((allowed) => { access = { at: Date.now(), allowed }; return allowed })
      access = { ...access, asking }
      asking.finally(() => { if (access.asking === asking) delete access.asking })
      await (fresh ? asking : Promise.race([asking, new Promise((r) => setTimeout(r, 1500))]))
    }
    return { can: true, via: 'bridgekeys', asks: 'accessibility', allowed: access.allowed }
  }
  if (IS_WIN) return { can: true, via: 'sendinput', allowed: true }
  if (wayland() && !x11()) return { can: false, via: null, why: "This computer's desktop is Wayland, which lets no app move the pointer or press keys for another, so it can be viewed but not controlled." }
  if (!x11()) return { can: false, via: null, why: 'There\'s no desktop on this computer to control (no display).' }
  if (!(await findXdotool())) return { can: false, via: 'xdotool', why: 'Install xdotool to control this computer from your other devices (sudo apt install xdotool, or your system\'s package), then turn this on again.' }
  return { can: true, via: 'xdotool', allowed: true }
}
const askHelper = (args) => new Promise((resolve, reject) => execTool('bridgekeys', args, { direct: HELPER, timeout: 8000 }, (err, out) => {
  try { resolve(JSON.parse(String(out).trim().split('\n').pop())) } catch { reject(err || new Error('no answer')) }
}))

// ---------- pressing ----------
// start({ onLocal, onError, onWatch, onSecure, onRefused }): a sink for one or more sessions; onWatch(true | false |
// 'pointer'): whether it sees someone at the computer (pointer: only the pointer's moves, X11). send(ev, bounds, { agent }): ev as
// shared/remote.js cleanInput gives it, bounds the screen it's on ({ x, y, width, height } in the
// system's own points: on Windows its pixels, px); agent: an agent's (Screen Pilot, @screen), whose
// text and ⌘V the Mac's helper refuses where a password goes (onRefused). releaseAll(): every key and
// button let go. onSecure(on): macOS's Secure Input on or off (a Mac's helper only). ax(point): the
// control at a point of the desktop, { title, role, toolbar, app, identifier } or null (a Mac's
// helper only, a quarter of a second at most: { timeout: true } when it couldn't say in time).
// An agent's click ({ t: 'click', x, y, b, n }) and drag ({ t: 'drag', x, y, x2, y2, b }) each go to
// the helper as one action it does whole (down, moves, up): no button is left down between actions.
export function start({ onLocal = () => {}, onError = () => {}, onWatch = () => {}, onSecure = () => {}, onRefused = () => {} } = {}) {
  const held = { keys: new Set(), buttons: new Set() }
  const at = (ev, b) => {
    const r = b?.px || b || { x: 0, y: 0, width: 1, height: 1 }
    return { x: Math.round(r.x + ev.x * Math.max(1, r.width - 1)), y: Math.round(r.y + ev.y * Math.max(1, r.height - 1)) }
  }
  const os = TEST_INPUT ? 'test' : IS_MAC ? 'mac' : IS_WIN ? 'windows' : 'linux'
  const pending = new Map() // a look at a control: its id -> what takes the answer
  let axN = 0
  const str = (v, n) => String(v ?? '').slice(0, n)
  const onAx = (j) => {
    const f = pending.get(j.axid)
    if (!f) return
    pending.delete(j.axid)
    const x = j.focus
    // (What each key types in the layout in use, by the Mac's key code: { code: [plain, shifted] }.)
    if (j.chars !== undefined) return f(j.chars && typeof j.chars === 'object' ? j.chars : null)
    // (The front window's controls: Computer Use's list.)
    if (j.elements !== undefined) return f(Array.isArray(j.elements) ? { app: str(j.app, 120), appName: str(j.appName, 80), window: j.window && typeof j.window === 'object' ? { title: str(j.window.title, 120), frame: rect(j.window.frame) } : null, elements: j.elements.slice(0, 200).map((e) => (e && typeof e === 'object' ? { role: str(e.role, 40), name: str(e.name, 120), ...(typeof e.value === 'string' ? { value: e.value.slice(0, 200) } : {}), ...(e.focused === true ? { focused: true } : {}), ...(e.enabled === false ? { enabled: false } : {}), ...(typeof e.checked === 'boolean' ? { checked: e.checked } : {}), ...(e.selected === true ? { selected: true } : {}), ...(e.identifier ? { identifier: str(e.identifier, 120) } : {}), ...(e.toolbar === true ? { toolbar: true } : {}), frame: rect(e.frame) } : null)).filter((e) => e?.frame), ...(j.timeout === true ? { timeout: true } : {}) } : null)
    f(x && typeof x === 'object' ? { role: str(x.role, 40), subrole: str(x.subrole, 40), identifier: str(x.identifier, 120), description: str(x.description, 120), title: str(x.title, 120), placeholder: str(x.placeholder, 120), front: str(x.front, 120), secure: x.secure === true, ...(x.toolbar === true ? { toolbar: true } : {}), ...(typeof x.value === 'string' ? { value: x.value.slice(0, 4000) } : {}), ...(Array.isArray(x.sel) ? { sel: x.sel.slice(0, 2).map((n) => Number(n) || 0) } : {}), ...(x.timeout === true ? { timeout: true } : {}) }
      : { title: str(j.title, 80), role: str(j.role, 40), ...(j.toolbar === true ? { toolbar: true } : {}), ...(j.app ? { app: str(j.app, 120) } : {}), ...(j.appName ? { appName: str(j.appName, 80) } : {}), ...(j.identifier ? { identifier: str(j.identifier, 120) } : {}), ...(j.timeout === true ? { timeout: true } : {}), ...(rect(j.frame) ? { frame: rect(j.frame) } : {}), ...(Array.isArray(j.chain) ? { chain: j.chain.slice(0, 6).map((c) => ({ role: str(c?.role, 40), name: str(c?.name, 120), frame: rect(c?.frame) })) } : {}) })
  }
  // (A frame in the desktop's points: { x, y, width, height }, numbers only.)
  function rect(f) { return f && typeof f === 'object' && [f.x, f.y, f.width, f.height].every((n) => typeof n === 'number' && Number.isFinite(n)) ? { x: f.x, y: f.y, width: f.width, height: f.height } : null }
  const hooks = { onSecure, onRefused, onAx }
  const out = os === 'test' ? testWriter(onLocal, onWatch, hooks) : os === 'mac' ? helperWriter(HELPER, ['control'], onLocal, onError, { tool: 'bridgekeys' }, onWatch, hooks) : os === 'windows' ? powershellWriter(onLocal, onError, onWatch) : xdotoolWriter(onLocal, onError, onWatch)
  // (late: what it is when no answer came in time.)
  const look = (w, ms, late = null) => new Promise((resolve) => {
    if (!out.ask) return resolve(null)
    const id = ++axN
    const tm = setTimeout(() => { pending.delete(id); resolve(late) }, ms)
    pending.set(id, (v) => { clearTimeout(tm); resolve(v) })
    out.ask({ ...w, id })
  })
  const chars = () => look({ t: 'chars' }, 300)
  const ax = (pt) => (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y) ? look({ t: 'ax', x: Math.round(pt.x), y: Math.round(pt.y) }, 300, { title: '', role: '', timeout: true }) : Promise.resolve(null))
  // The focused control: { role, subrole, identifier, description, title, placeholder, front, secure,
  // value, sel } or null (a Mac's helper only).
  const focus = () => look({ t: 'focus' }, 400)
  // The front window's controls, for Computer Use (a Mac's helper only): within the helper's own
  // deadline, and null when no answer comes.
  const elements = () => look({ t: 'elements' }, 900)
  // One action, in that system's own words.
  const word = (ev, b) => {
    if (ev.t === 'move') return { t: 'move', ...at(ev, b) }
    if (ev.t === 'down' || ev.t === 'up') return { t: ev.t, b: ev.b, ...at(ev, b) }
    if (ev.t === 'click') return { t: 'click', b: ev.b, n: ev.n, ...at(ev, b) }
    if (ev.t === 'drag') { const z = at({ x: ev.x2, y: ev.y2 }, b); return { t: 'drag', b: ev.b, ...at(ev, b), x2: z.x, y2: z.y } }
    if (ev.t === 'wheel') return { t: 'wheel', dx: ev.dx, dy: ev.dy, ...(ev.x == null ? {} : at(ev, b)) }
    if (ev.t === 'key') return { t: 'key', k: keyFor(ev.code, os === 'test' ? 'mac' : os), code: ev.code, down: ev.down, ...(os === 'windows' && WIN_EXTENDED.has(ev.code) ? { ext: 1 } : {}) }
    if (ev.t === 'text') return { t: 'text', s: ev.s }
    return null
  }
  const send = (ev, b, { agent = false } = {}) => {
    const w0 = word(ev, b)
    if (!w0) return
    const w = agent && (ev.t === 'text' || ev.t === 'key') ? { ...w0, agent: true } : w0
    if (ev.t === 'key') { if (ev.down) held.keys.add(ev.code); else held.keys.delete(ev.code) }
    if (ev.t === 'down') held.buttons.add(ev.b)
    if (ev.t === 'up') held.buttons.delete(ev.b)
    out.write(w)
  }
  // Nothing left pressed: a session that ends, or pauses for someone at the computer, lets go of
  // every key and button it was holding (a ⌘ left down would turn their typing into shortcuts).
  // (How many it let go of: none, when nothing was held.)
  const releaseAll = (b) => {
    const n = held.keys.size + held.buttons.size
    for (const code of [...held.keys].sort((x, y) => MODIFIERS.has(x) - MODIFIERS.has(y))) out.write({ t: 'key', k: keyFor(code, os === 'test' ? 'mac' : os), code, down: false, ...(os === 'windows' && WIN_EXTENDED.has(code) ? { ext: 1 } : {}) })
    for (const btn of held.buttons) out.write({ t: 'up', b: btn, ...(out.last || at({ x: 0.5, y: 0.5 }, b)) })
    held.keys.clear()
    held.buttons.clear()
    return n
  }
  return { send, releaseAll, ax, focus, chars, elements, stop: () => { try { releaseAll() } catch { /* gone */ } out.stop() }, os }
}

// The tests' stand-in: each action a line in the file; <file>.local touched is someone here, and
// <file>.esc their Esc key (a line written there each time it's pressed).
// (BRIDGE_TEST_INPUT_NOWATCH: one whose watch didn't start.)
// <file>.secure there is Secure Input on (an agent's text and ⌘V refused then, as the Mac's helper
// does), and <file>.ax, a JSON list of { x, y, width, height, title, role, toolbar, app } on the
// desktop, the controls a look at a point finds (late: true, one it doesn't answer in time;
// timeout: true, one it says it ran out of time on). <file>.chars: what each key types in a layout,
// { "<Mac key code>": [plain, shifted] } (none: a US layout's). A click or drag is written as the helper does
// it, every event of it at once: move, down, (moves,) up.
function testWriter(onLocal, onWatch = () => {}, hooks = {}) {
  let stopped = false
  setTimeout(() => onWatch(process.env.BRIDGE_TEST_INPUT_NOWATCH !== '1'), 0)
  const local = `${TEST_INPUT}.local`
  const esc = `${TEST_INPUT}.esc`
  const secure = () => fs.existsSync(`${TEST_INPUT}.secure`)
  let secureSaid = null
  let cmdDown = false
  let seen = (() => { try { return fs.statSync(local).mtimeMs } catch { return 0 } })()
  let escs = (() => { try { return fs.readFileSync(esc, 'utf8').split('\n').filter(Boolean).length } catch { return 0 } })()
  const timer = setInterval(() => {
    let m = 0
    try { m = fs.statSync(local).mtimeMs } catch { m = 0 }
    if (m > seen) { seen = m; onLocal({}) }
    let n = escs
    try { n = fs.readFileSync(esc, 'utf8').split('\n').filter(Boolean).length } catch { /* none yet */ }
    for (; escs < n; escs++) onLocal({ esc: true })
    const sec = secure()
    if (sec !== secureSaid) { secureSaid = sec; hooks.onSecure?.(sec) }
  }, 100)
  timer.unref?.()
  return {
    write: (w) => {
      if (stopped) return
      if (w.t === 'key' && w.code === 'MetaLeft') cmdDown = !!w.down
      if (w.agent && (w.t === 'text' || (w.t === 'key' && w.down && w.code === 'KeyV' && cmdDown)) && secure()) { hooks.onRefused?.('secure'); return }
      const now = Date.now()
      const line = (x) => `${JSON.stringify({ ...x, at: now })}\n`
      if (w.t === 'click') { let out = line({ t: 'move', x: w.x, y: w.y }); for (let i = 0; i < w.n; i++) out += line({ t: 'down', b: w.b, x: w.x, y: w.y, whole: true }) + line({ t: 'up', b: w.b, x: w.x, y: w.y, whole: true }); fs.appendFileSync(TEST_INPUT, out); return }
      if (w.t === 'drag') {
        let out = line({ t: 'move', x: w.x, y: w.y }) + line({ t: 'down', b: w.b, x: w.x, y: w.y, whole: true })
        for (let i = 1; i <= 10; i++) out += line({ t: 'move', x: Math.round(w.x + ((w.x2 - w.x) * i) / 10), y: Math.round(w.y + ((w.y2 - w.y) * i) / 10) })
        fs.appendFileSync(TEST_INPUT, out + line({ t: 'up', b: w.b, x: w.x2, y: w.y2, whole: true }))
        return
      }
      fs.appendFileSync(TEST_INPUT, line(w))
    },
    // (<file>.focus: the focused control, as JSON; none, and the helper says nothing of it.)
    ask: (w) => {
      if (w.t === 'chars') {
        let c = null
        try { c = JSON.parse(fs.readFileSync(`${TEST_INPUT}.chars`, 'utf8')) } catch { /* a US layout */ }
        setTimeout(() => hooks.onAx?.({ axid: w.id, chars: c }), 5)
        return
      }
      // (<file>.elements: the front window's controls, as the helper would say them.)
      if (w.t === 'elements') {
        let e = null
        try { e = JSON.parse(fs.readFileSync(`${TEST_INPUT}.elements`, 'utf8')) } catch { /* none */ }
        if (e) setTimeout(() => hooks.onAx?.({ axid: w.id, ...e }), 5)
        return
      }
      if (w.t === 'focus') {
        let f = null
        try { f = JSON.parse(fs.readFileSync(`${TEST_INPUT}.focus`, 'utf8')) } catch { /* none */ }
        if (f) setTimeout(() => hooks.onAx?.({ axid: w.id, focus: f }), 5)
        return
      }
      let list = []
      try { list = JSON.parse(fs.readFileSync(`${TEST_INPUT}.ax`, 'utf8')) } catch { /* none */ }
      const hit = list.find((r) => w.x >= r.x && w.y >= r.y && w.x < r.x + r.width && w.y < r.y + r.height)
      if (hit?.late) return
      setTimeout(() => hooks.onAx?.({ axid: w.id, title: hit?.title || '', role: hit?.role || '', ...(hit?.toolbar ? { toolbar: true } : {}), ...(hit?.app ? { app: hit.app } : {}), ...(hit?.appName ? { appName: hit.appName } : {}), ...(hit?.timeout ? { timeout: true } : {}), ...(hit ? { frame: { x: hit.x, y: hit.y, width: hit.width, height: hit.height }, chain: [{ role: hit.role || '', name: hit.title || '', frame: { x: hit.x, y: hit.y, width: hit.width, height: hit.height } }] } : {}) }), 5)
    },
    stop: () => { stopped = true; clearInterval(timer) },
  }
}

// A helper that reads actions on stdin (bridgekeys control, or PowerShell's), started once and kept
// while anything controls this computer.
function helperWriter(bin, args, onLocal, onError, opts = {}, onWatch = () => {}, hooks = {}) {
  let p = null
  let buf = ''
  let dead = false
  const { tool = null, ...more } = opts
  const begin = () => {
    p = tool ? spawnTool(tool, args, { direct: bin, stdio: ['pipe', 'pipe', 'ignore'] }) : spawn(bin, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, ...more })
    p.stdout.on('data', (d) => {
      buf += d
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        let j
        try { j = JSON.parse(line) } catch { continue }
        // (esc: the person's own Esc key, for Esc twice: remote.js.)
        if (j.local) onLocal({ esc: j.esc === true })
        else if (j.axid != null) hooks.onAx?.(j)
        else if (typeof j.secure === 'boolean') hooks.onSecure?.(j.secure)
        else if (j.refused) hooks.onRefused?.(String(j.refused))
        // (A helper from before it said: taken as watching, as it did then.)
        else if (j.ready) onWatch(j.watch !== false)
        // (Its watch gone later: macOS turned it off, and it wouldn't come back on.)
        else if (j.watch === false) onWatch(false)
        else if (j.error) onError(j.error === 'accessibility' ? 'accessibility' : String(j.error))
      }
    })
    p.on('error', (e) => { dead = true; onError(e.message) })
    p.on('exit', (code) => { if (!dead && code) onError(`the input helper stopped (${code})`); p = null })
    p.stdin.on('error', () => {})
  }
  begin()
  const self = {
    last: null,
    write: (w) => {
      if (!p) begin()
      if (w.x2 != null) self.last = { x: w.x2, y: w.y2 }
      else if (w.x != null) self.last = { x: w.x, y: w.y }
      try { p.stdin.write(`${JSON.stringify(w)}\n`) } catch { /* restarting */ }
    },
    // (A look at a control: not where the pointer is.)
    ask: (w) => { if (!p) begin(); try { p.stdin.write(`${JSON.stringify(w)}\n`) } catch { /* restarting */ } },
    stop: () => { dead = true; try { p?.stdin.end() } catch { /* gone */ } setTimeout(() => { try { p?.kill() } catch { /* gone */ } }, 500) },
  }
  return self
}

// Windows: SendInput, with low-level hooks for someone at the computer (input that isn't injected).
const PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Threading; using System.IO;
public static class BridgeInput {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr h; public uint m; public IntPtr w, l; public uint t; public int x, y; }
  delegate IntPtr Hook(int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, Hook fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
  static Hook mouse, keys; static long said;
  static void Say(string s) { lock (Console.Out) { Console.Out.WriteLine(s); Console.Out.Flush(); } }
  // (Its flags: KBDLLHOOKSTRUCT's after vkCode and scanCode, MSLLHOOKSTRUCT's after pt and mouseData.)
  static void Local(IntPtr l, int at, uint injected) {
    if (((uint)Marshal.ReadInt32(l, at) & injected) != 0) return;
    long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    if (now - said > 250) { said = now; Say("{\"local\":" + now + "}"); }
  }
  static void Send(INPUT i) { SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT))); }
  static void Mouse(uint flags, int x, int y, uint data) {
    INPUT i = new INPUT(); i.type = 0;
    int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = Math.Max(1, GetSystemMetrics(78) - 1), vh = Math.Max(1, GetSystemMetrics(79) - 1);
    i.u.mi.dx = (int)((x - vx) * 65535L / vw); i.u.mi.dy = (int)((y - vy) * 65535L / vh);
    i.u.mi.dwFlags = flags | 0x8000 | 0x4000 | 0x0001; i.u.mi.mouseData = data; Send(i);
  }
  static void Key(ushort vk, bool down, bool ext, ushort scan, uint more) {
    INPUT i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = scan;
    i.u.ki.dwFlags = (down ? 0u : 2u) | (ext ? 1u : 0u) | more; Send(i);
  }
  static string Field(string line, string name) {
    int a = line.IndexOf("\"" + name + "\":"); if (a < 0) return null; a += name.Length + 3; if (a >= line.Length) return null;
    if (line[a] == '"') { var sb = new System.Text.StringBuilder(); for (int i = a + 1; i < line.Length; i++) { char c = line[i]; if (c == '\\' && i + 1 < line.Length) { char n = line[++i]; if (n == 'n') sb.Append('\n'); else if (n == 'r') sb.Append('\r'); else if (n == 't') sb.Append('\t'); else if (n == 'u' && i + 4 < line.Length) { sb.Append((char)Convert.ToInt32(line.Substring(i + 1, 4), 16)); i += 4; } else sb.Append(n); } else if (c == '"') break; else sb.Append(c); } return sb.ToString(); }
    int b = a; while (b < line.Length && line[b] != ',' && line[b] != '}') b++; return line.Substring(a, b - a);
  }
  static int Num(string line, string name) { string v = Field(line, name); double d; return v != null && double.TryParse(v, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out d) ? (int)d : 0; }
  static void Act(string line) {
    string t = Field(line, "t");
    uint[] downs = { 0x0002, 0x0020, 0x0008 }, ups = { 0x0004, 0x0040, 0x0010 };
    if (t == "move") Mouse(0, Num(line, "x"), Num(line, "y"), 0);
    else if (t == "down") Mouse(downs[Math.Max(0, Math.Min(2, Num(line, "b")))], Num(line, "x"), Num(line, "y"), 0);
    else if (t == "up") Mouse(ups[Math.Max(0, Math.Min(2, Num(line, "b")))], Num(line, "x"), Num(line, "y"), 0);
    else if (t == "click") {
      int b = Math.Max(0, Math.Min(2, Num(line, "b"))), n = Math.Max(1, Math.Min(3, Num(line, "n"))), x = Num(line, "x"), y = Num(line, "y");
      Mouse(0, x, y, 0); Thread.Sleep(30);
      for (int k = 0; k < n; k++) { Mouse(downs[b], x, y, 0); Thread.Sleep(40); Mouse(ups[b], x, y, 0); Thread.Sleep(70); }
    }
    else if (t == "drag") {
      int b = Math.Max(0, Math.Min(2, Num(line, "b"))), x = Num(line, "x"), y = Num(line, "y"), x2 = Num(line, "x2"), y2 = Num(line, "y2");
      Mouse(0, x, y, 0); Thread.Sleep(30); Mouse(downs[b], x, y, 0); Thread.Sleep(80);
      for (int k = 1; k <= 10; k++) { Mouse(0, x + (x2 - x) * k / 10, y + (y2 - y) * k / 10, 0); Thread.Sleep(25); }
      Mouse(ups[b], x2, y2, 0);
    }
    else if (t == "wheel") {
      INPUT i = new INPUT(); i.type = 0; int dy = -Num(line, "dy"), dx = Num(line, "dx");
      if (dy != 0) { i.u.mi.dwFlags = 0x0800; i.u.mi.mouseData = (uint)dy; Send(i); }
      if (dx != 0) { i.u.mi.dwFlags = 0x1000; i.u.mi.mouseData = (uint)dx; Send(i); }
    }
    else if (t == "key") Key((ushort)Num(line, "k"), Field(line, "down") == "true", Field(line, "ext") == "1", 0, 0);
    else if (t == "text") { string s = Field(line, "s") ?? ""; foreach (char c in s) { Key(0, true, false, c, 4); Key(0, false, false, c, 4); } }
  }
  public static void Run() {
    SetProcessDPIAware();
    new Thread(() => { string line; while ((line = Console.In.ReadLine()) != null) { try { Act(line); } catch { } } Environment.Exit(0); }) { IsBackground = true }.Start();
    mouse = (c, w, l) => { if (c >= 0) Local(l, 12, 1); return CallNextHookEx(IntPtr.Zero, c, w, l); };
    keys = (c, w, l) => { if (c >= 0) Local(l, 8, 0x10); return CallNextHookEx(IntPtr.Zero, c, w, l); };
    IntPtr me = GetModuleHandle(null);
    IntPtr hm = SetWindowsHookEx(14, mouse, me, 0), hk = SetWindowsHookEx(13, keys, me, 0);
    Say("{\"ready\":true,\"watch\":" + (hm != IntPtr.Zero && hk != IntPtr.Zero ? "true" : "false") + "}");
    MSG m; while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
  }
}
'@
[BridgeInput]::Run()
`
// The script goes as PowerShell's command (encoded), so stdin carries the actions alone.
const powershellWriter = (onLocal, onError, onWatch) => helperWriter('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], onLocal, onError, {}, onWatch)

// X11: xdotool, the actions of one message in one run of it; someone moving the mouse is seen by
// where the pointer is, between runs.
function xdotoolWriter(onLocal, onError, onWatch = () => {}) {
  setTimeout(() => onWatch('pointer'), 0)
  let queue = []
  let running = false
  let last = null // where Bridge AI last put the pointer
  let lastAt = 0
  const BTN = [1, 2, 3]
  const words = (w) => {
    if (w.t === 'move') return ['mousemove', '--', String(w.x), String(w.y)]
    if (w.t === 'down') return ['mousemove', '--', String(w.x), String(w.y), 'mousedown', String(BTN[w.b] || 1)]
    if (w.t === 'click') return ['mousemove', '--', String(w.x), String(w.y), 'click', '--repeat', String(w.n || 1), '--delay', '110', String(BTN[w.b] || 1)]
    if (w.t === 'drag') {
      const out = ['mousemove', '--', String(w.x), String(w.y), 'mousedown', String(BTN[w.b] || 1), 'sleep', '0.08']
      for (let i = 1; i <= 10; i++) out.push('mousemove', '--', String(Math.round(w.x + ((w.x2 - w.x) * i) / 10)), String(Math.round(w.y + ((w.y2 - w.y) * i) / 10)), 'sleep', '0.025')
      return [...out, 'mouseup', String(BTN[w.b] || 1)]
    }
    if (w.t === 'up') return ['mousemove', '--', String(w.x), String(w.y), 'mouseup', String(BTN[w.b] || 1)]
    if (w.t === 'wheel') {
      const out = []
      for (let n = Math.min(10, Math.round(Math.abs(w.dy) / 40)); n > 0; n--) out.push('click', w.dy < 0 ? '4' : '5')
      for (let n = Math.min(10, Math.round(Math.abs(w.dx) / 40)); n > 0; n--) out.push('click', w.dx < 0 ? '6' : '7')
      return out
    }
    if (w.t === 'key' && w.k) return [w.down ? 'keydown' : 'keyup', String(w.k)]
    if (w.t === 'text') { const s = String(w.s || '').replace(/\0/g, ''); return s ? ['type', '--delay', '0', '--', s] : [] }
    return []
  }
  const flush = () => {
    if (running || !queue.length) return
    const args = queue.flatMap(words)
    queue = []
    if (!args.length) return
    running = true
    execFile('xdotool', args, { timeout: 10000 }, (err) => { running = false; if (err) onError(err.message); flush() })
  }
  const watch = setInterval(() => {
    if (!last || Date.now() - lastAt < 400 || running) return
    execFile('xdotool', ['getmouselocation', '--shell'], { timeout: 2000 }, (err, out) => {
      if (err) return
      const x = Number(/X=(\d+)/.exec(out)?.[1]), y = Number(/Y=(\d+)/.exec(out)?.[1])
      if (Number.isFinite(x) && last && Date.now() - lastAt >= 400 && (Math.abs(x - last.x) > 3 || Math.abs(y - last.y) > 3)) { last = { x, y }; onLocal() }
    })
  }, 250)
  watch.unref?.()
  const self = {
    last: null,
    write: (w) => {
      if (w.x != null) { last = w.x2 != null ? { x: w.x2, y: w.y2 } : { x: w.x, y: w.y }; lastAt = Date.now(); self.last = last }
      // (A click or a drag is never dropped: its button would be left down, or its press never let go.)
      const release = w.t === 'up' || w.t === 'click' || w.t === 'drag' || (w.t === 'key' && !w.down)
      if (w.t === 'move' && queue.length && queue[queue.length - 1].t === 'move') queue[queue.length - 1] = w
      else if (release || queue.length < 200) queue.push(w)
      flush()
    },
    stop: () => clearInterval(watch),
  }
  return self
}

// ---------- the clipboard ----------
// Text only, both ways, while a session may control this computer.
const run = (bin, args, input) => new Promise((resolve, reject) => {
  const p = execFile(bin, args, { timeout: 8000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, out) => (err ? reject(err) : resolve(String(out))))
  if (input != null) { p.stdin.on('error', () => {}); p.stdin.end(input) }
})
async function linuxTool(read) {
  if (wayland() && await which('wl-copy').catch(() => null)) return read ? ['wl-paste', ['--no-newline']] : ['wl-copy', []]
  if (await which('xclip').catch(() => null)) return ['xclip', ['-selection', 'clipboard', ...(read ? ['-o'] : [])]]
  if (await which('xsel').catch(() => null)) return ['xsel', ['--clipboard', read ? '--output' : '--input']]
  return null
}
export async function readClipboard() {
  if (TEST_CLIP) { try { return fs.readFileSync(TEST_CLIP, 'utf8') } catch { return '' } }
  if (IS_MAC) return run('pbpaste', [])
  if (IS_WIN) return (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-Clipboard -Raw'])).replace(/\r?\n$/, '')
  const tool = await linuxTool(true)
  if (!tool) throw new Error('Install wl-clipboard, xclip or xsel to share the clipboard with this computer.')
  return run(...tool)
}
export async function writeClipboard(text) {
  const s = String(text).slice(0, 1_000_000)
  if (TEST_CLIP) { fs.writeFileSync(TEST_CLIP, s); return }
  if (IS_MAC) return void await run('pbcopy', [], s)
  if (IS_WIN) return void await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$t = [Console]::In.ReadToEnd(); Set-Clipboard -Value $t'], s)
  const tool = await linuxTool(false)
  if (!tool) throw new Error('Install wl-clipboard, xclip or xsel to share the clipboard with this computer.')
  await run(tool[0], tool[1], s)
}
