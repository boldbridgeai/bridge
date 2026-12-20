// What the desktop app knew as its window or graphics process went away, or its server ended by
// itself: a crash report's "Context, as codes" lines, written one way and checked the same way: by
// the server (server/crashes.js, from what the desktop app says: desktop/crashes.js) as it keeps a
// crash, and by the crash server (counts/worker.js) over what arrives, from an app of any version or
// a fork. Each line is a field from this list, its value in the one shape the list gives it; any
// other line there is left out, not cleaned. Codes and counts only: nothing here can say anything of
// anyone (no name, no folder, no window's title, nothing typed or said).
//   ending       how this run was ending, if it was: none, or quit or relaunch by who started it
//   started      how this run started: first (none before it here), after unknown (the last run
//                ended without a word: the app itself crashed, Force Quit, the power), or after the
//                last run's quit or relaunch, and how long after
//   up           how long since the app started
//   starts       times the app started in the last ten minutes, this one too
//   exit         what the exit code says: on macOS and Linux it's a wait status, so exited with a
//                number, or ended by a signal (8704 is exited with 34, the graphics process
//                restarting itself after its GPU context was lost); on Windows, a code up to 255
//   features     Electron's app.getGPUFeatureStatus(): each feature and its state
//   device       the graphics chip in use, from app.getGPUInfo('basic'): its vendor and device ids
//                (PCI ids, the same on every computer with that chip; never a serial)
//   gone         times the graphics process went away in this run, this one too
//   window       whether one of the app's windows was showing, and in front
//   recovered    whether it came back in the next five seconds: for the graphics process, the
//                window in front drew a frame (yes) or didn't (no); otherwise, or with no window in
//                front, a window finished loading (yes) or a load failed (no); else unknown
//   permissions  what the app last asked of the system in the ten minutes before (a permission and
//                the step), and how long before
// Each length of time is a step (span): to the second under a minute, then whole minutes, hours
// and days, so reports can't be lined up by it.
// Who: you (the app's own Quit: its menu, the menu bar's, Quit and Stop Agents), os (the system or
// another program asked it to quit: System Settings' Quit & Reopen, the Dock's Quit, a signal),
// system (the computer shutting down, restarting or logging out, as the app heard first), update (an
// update's installer), permissions (Restart Bridge AI, to finish allowing something or to apply a
// setting) or device (another of your devices asked it to reopen, for Screen Recording).
export const BY = ['you', 'os', 'system', 'update', 'permissions', 'device']
// (The ones the app asks for itself, desktop/permissions.js, and the panes its tile shows, tile.js.)
export const PERMISSIONS = ['screen', 'accessibility', 'input-monitoring', 'microphone', 'notifications', 'full-disk', 'files', 'calendars', 'automation', 'audio']
export const STEPS = ['ask', 'open', 'reset', 'tile', 'restart']
// Electron 45's features and their states, as Chromium 156 names them (content/browser/gpu/
// compositor_util.cc GetFeatureStatusImpl).
export const FEATURES = ['2d_canvas', 'gpu_compositing', 'webgl', 'video_decode', 'video_encode', 'rasterization', 'opengl', 'vulkan', 'multiple_raster_threads', 'surface_control', 'raw_draw', 'direct_rendering_display_compositor', 'webgpu', 'skia_graphite', 'webnn', 'trees_in_viz', 'webgpu_on_vk_via_gl_interop']
export const STATES = ['enabled', 'enabled_on', 'enabled_force', 'enabled_force_on', 'enabled_readback', 'disabled_off', 'disabled_off_ok', 'disabled_software', 'unavailable_off', 'unavailable_software']

// (Every name and code on these lists is letters, digits, - and _: as they are in a pattern.)
const one = (list) => list.join('|')
const nat = (n, max) => (Number.isFinite(n) && n >= 0 ? Math.min(Math.round(n), max) : null)
const hex = (n) => (Number.isInteger(n) && n >= 0 && n <= 0xffff ? `0x${n.toString(16).padStart(4, '0')}` : null)
const by = (x) => (BY.includes(x) ? x : null)
// A length of time in seconds as its step: 42 s, 12 min, 3 h, 2 days (999 at most).
export function span(sec) {
  const s = nat(sec, 1e9)
  if (s == null) return null
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.floor(s / 60)} min`
  if (s < 86400) return `${Math.floor(s / 3600)} h`
  const d = Math.min(Math.floor(s / 86400), 999)
  return `${d} ${d === 1 ? 'day' : 'days'}`
}
const SPAN = '(?:[1-5]?\\d s|[1-5]?\\d min|(?:1?\\d|2[0-3]) h|1 day|(?:[2-9]|[1-9]\\d{1,2}) days)'
const how = (x) => (x === 'quit' || x === 'relaunch' ? x : null)

// Each field: its line's name, its value from what the desktop app says (null: left out), and the
// one shape that value has, which the crash server holds a line to.
const FIELDS = [
  ['ending', 'ending', (e) => (e === null ? 'none' : how(e?.how) && by(e?.by) ? `${e.how} by ${e.by}` : null), new RegExp(`^(?:none|(?:quit|relaunch) by (?:${one(BY)}))$`)],
  ['started', 'started', (s) => (s === 'first' || s === 'unknown' ? (s === 'first' ? 'first' : 'after unknown') : how(s?.how) && by(s?.by) && span(s?.after) ? `after ${s.how} by ${s.by}, ${span(s.after)} later` : null), new RegExp(`^(?:first|after unknown|after (?:quit|relaunch) by (?:${one(BY)}), ${SPAN} later)$`)],
  ['up', 'up', (n) => span(n), new RegExp(`^${SPAN}$`)],
  ['starts', 'starts in 10 minutes', (n) => (nat(n, 999) ? String(nat(n, 999)) : null), /^[1-9]\d{0,2}$/],
  ['exit', 'exit', (x) => (Number.isInteger(x?.code) && x.code >= 0 && x.code <= 255 ? `exited with ${x.code}` : Number.isInteger(x?.signal) && x.signal > 0 && x.signal < 128 ? `signal ${x.signal}` : null), /^(?:exited with \d{1,3}|signal \d{1,3})$/],
  ['features', 'features', (f) => {
    const kept = f && typeof f === 'object' ? FEATURES.filter((k) => STATES.includes(f[k])).map((k) => `${k} ${f[k]}`) : []
    return kept.length ? kept.join(', ') : null
  }, new RegExp(`^(?:(?:${one(FEATURES)}) (?:${one(STATES)}))(?:, (?:${one(FEATURES)}) (?:${one(STATES)})){0,${FEATURES.length - 1}}$`)],
  ['device', 'device', (d) => (hex(d?.vendorId) && hex(d?.deviceId) ? `vendor ${hex(d.vendorId)}, device ${hex(d.deviceId)}` : null), /^vendor 0x[0-9a-f]{4}, device 0x[0-9a-f]{4}$/],
  ['gone', 'gone this run', (n) => (nat(n, 9999) ? String(nat(n, 9999)) : null), /^[1-9]\d{0,3}$/],
  ['window', 'window', (w) => (w === null ? 'none' : typeof w?.visible === 'boolean' ? (w.visible ? `showing, ${w.focused ? 'in front' : 'not in front'}` : 'hidden') : null), /^(?:none|hidden|showing, (?:in front|not in front))$/],
  ['recovered', 'recovered', (r) => (r === true ? 'yes' : r === false ? 'no' : r === null ? 'unknown' : null), /^(?:yes|no|unknown)$/],
  ['permissions', 'permissions', (p) => (p === null ? 'none' : PERMISSIONS.includes(p?.kind) && STEPS.includes(p?.step) && Number.isFinite(p?.ago) && p.ago <= 600 ? `${p.kind} ${p.step}, ${span(p.ago)} before` : null), new RegExp(`^(?:none|(?:${one(PERMISSIONS)}) (?:${one(STEPS)}), ${SPAN} before)$`)],
]
export const HEAD = 'Context, as codes:'

// What the desktop app said, kept as each field's value in its shape ({ up: '41 s', ... }); anything
// else, and any field that isn't on the list, left out. A value already in its shape (kept so
// before) stays as it is.
export function contextOf(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null
  const out = {}
  for (const [key, , of, re] of FIELDS) {
    if (!Object.hasOwn(c, key)) continue
    let v = null
    try { v = typeof c[key] === 'string' && re.test(c[key]) ? c[key] : of(c[key]) } catch { v = null }
    if (typeof v === 'string' && re.test(v)) out[key] = v
  }
  return Object.keys(out).length ? out : null
}
// For the server to keep with the crash (cache/crash.json) until its report is written: the fields
// in their shapes, as contextOf has them; nothing the app said that isn't.
export const keep = contextOf
// Those as the report's lines, in the list's order (none: no lines at all).
export function contextLines(c) {
  const kept = contextOf(c)
  if (!kept) return []
  return [HEAD, ...FIELDS.filter(([key]) => kept[key]).map(([key, name]) => `  ${name}: ${kept[key]}`)]
}

// A report's details as they arrive (counts/worker.js): in each "Context, as codes:" part, only the
// lines that are a field on the list in its shape, once each, in the list's order; any other line in
// it left out (and the part, with none left). The rest of the text is as it came.
export function checkContext(text) {
  const lines = String(text ?? '').split('\n')
  const out = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== HEAD) { out.push(lines[i]); continue }
    const seen = {}
    while (i + 1 < lines.length && /^ {2}\S/.test(lines[i + 1])) {
      const m = /^ {2}([a-z][a-z0-9 ]{0,30}): (.{1,600})$/.exec(lines[++i])
      const f = m && FIELDS.find(([, name]) => name === m[1])
      if (f && !seen[f[0]] && f[3].test(m[2])) seen[f[0]] = m[2]
    }
    const kept = FIELDS.filter(([key]) => seen[key]).map(([key, name]) => `  ${name}: ${seen[key]}`)
    if (kept.length) out.push(HEAD, ...kept)
  }
  return out.join('\n')
}
