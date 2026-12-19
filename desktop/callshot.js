// Capture on a call with no screen watched (src/components/meetings/recording.jsx capture): one
// picture of the call's own window, found here by the call app the server found on the meeting
// (Teams, new or classic, Zoom, …), with no picker to click in. macOS's picker gave nothing on a
// Teams call (19 Dec: no answer for a minute, asked again five times), and the window picked in it
// before was Teams' small call window, not the stage, so Capture kept little or nothing.
//
// Which window: of the call app's windows on screen (bridgecapture list: normal level, on screen), the
// one in front (z, the window server's order front to back; the list's own order where it isn't
// given), of those at least 640 x 400 where there's one (else at least 320 x 200). In a meeting that's
// its meeting window, over Teams' main window of chats and activity, which is often bigger and is
// on screen though covered (the biggest, as callwatch reads words, took it: the security review of
// #574, F2); its sharing bar and its small call window are smaller. No title is gone by: they're in
// the language Teams is in. A wrong window is one click to undo: the floating card shows each
// picture Capture keeps for a few seconds, with Undo. A browser's (Teams or Meet in a tab) only at
// the window the server's detection picked for the call (calls.js callWindow), never another tab's.
//
// Who: main.js lets only the window recording the meeting ask, while the server says that meeting
// records with that call app (callLooks.recording, the same as the words and faces it reads there).
// Taken by Bridge AI's own bridgecapture (screenhelper.js, checked before it runs); the picture goes to
// that page and nowhere else, and nothing is kept here. What comes back says which window was found
// (its app and size, never its title) for the page's line in the log. One at a time (busy): a click
// while one is being taken is told so, not run beside it (main.js).
//
// create({ helper, platform }): helper is screenhelper.js's (null where there's none). take({ app,
// bundles, window }): { png, app, bundle, w, h } or { error, why } with error one of: mac (not a Mac),
// helper (no screen tools here), not-allowed (Screen Recording off for Bridge AI), unsigned (the tool
// isn't the one built with this app), no-window (none of the app's windows on screen), gone (it
// closed meanwhile), failed (anything else).
const LIST_MS = 8000
const SHOT_MS = 15_000
const ID = /^window:\d{1,10}$/
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0)

// The call's window among bridgecapture's list: { id, bundle, w, h } or null. bundles: the call app's
// bundle IDs; window: a browser's call window as the server picked it (its number), else null.
function pick(windows, bundles, window = null) {
  const want = new Set(bundles || [])
  const all = (Array.isArray(windows) ? windows : []).map((x, i) => ({ x, i })).filter(({ x }) => x && ID.test(String(x.id)) && want.has(String(x.bundle || '')))
    .map(({ x, i }) => ({ id: String(x.id), bundle: String(x.bundle), w: num(x.w), h: num(x.h), z: Number.isInteger(x.z) && x.z >= 0 ? x.z : 1e6 + i }))
  const fits = all.filter((x) => x.w >= 320 && x.h >= 200 && (window == null || x.id === `window:${window}`))
  const big = fits.filter((x) => x.w >= 640 && x.h >= 400)
  return (big.length ? big : fits).sort((a, b) => a.z - b.z)[0] || null
}

function create({ helper = null, platform = process.platform } = {}) {
  async function take({ app, bundles, window = null } = {}) {
    if (platform !== 'darwin') return { error: 'mac', why: 'Capture finds a call\'s window only on a Mac.' }
    if (!helper) return { error: 'helper', why: 'Bridge AI\'s screen tools aren\'t in this build.' }
    const fail = (r, j) => {
      const said = `${j?.error || ''} ${String(r?.stderr || '')} ${r?.error?.helper || ''}`
      if (/not-allowed/.test(said)) return { error: 'not-allowed', why: 'Screen Recording is off for Bridge AI.' }
      if (/unsigned/.test(said)) return { error: 'unsigned', why: String(r?.error?.message || 'bridgecapture isn\'t the one built with this Bridge AI.').slice(0, 200) }
      if (r?.error?.code === 'EHELPER') return { error: 'helper', why: String(r.error.message || '').slice(0, 200) }
      return null
    }
    const r = await helper.run('bridgecapture', ['list'], { timeout: LIST_MS, maxBuffer: 1024 * 1024 }).catch((e) => ({ error: e }))
    let j = null
    try { j = JSON.parse(String(r?.stdout || '').trim().split('\n').pop()) } catch { /* below */ }
    if (!j || j.error) return fail(r, j) || { error: 'failed', why: `macOS didn't list the windows${j?.why ? ` (${String(j.why).slice(0, 120)})` : r?.error ? ` (${String(r.error.message || r.error).slice(0, 120)})` : ''}.` }
    const w = pick(j.windows, bundles, window)
    if (!w) return { error: 'no-window', why: `${app} has no window open on the screen${window != null ? ' for the call' : ''}.` }
    const s = await helper.run('bridgecapture', ['shot', w.id], { timeout: SHOT_MS, maxBuffer: 256 * 1024 * 1024, encoding: 'buffer' }).catch((e) => ({ error: e }))
    if (s?.code === 0 && s.stdout?.length > 8 && s.stdout.subarray(0, 8).equals(PNG)) return { png: s.stdout, app, bundle: w.bundle, w: w.w, h: w.h }
    if (/"gone"/.test(String(s?.stderr || ''))) return { error: 'gone', why: `${app}'s window closed, or was minimized, as it was taken.`, w: w.w, h: w.h }
    return fail(s, null) || { error: 'failed', why: `Bridge AI couldn't take ${app}'s window${s?.error ? ` (${String(s.error.message || s.error).slice(0, 120)})` : s?.code != null ? ` (bridgecapture ended ${s.code})` : ''}.`, w: w.w, h: w.h }
  }
  return { take }
}

module.exports = { create, pick }
