// A tool's long job in the Dock and the system's notifications. The job runs in Bridge AI's server
// (server/tools/), so it keeps going with the window closed, and the server keeps the computer awake
// while it runs (server/awake.js). What it shows comes from the app's own feed (event: tools, which
// main.js hears), as the job moves; nothing here runs on a timer.
//   The Dock's progress bar (a Mac; the taskbar's on Windows, the launcher's on Linux where one shows
//   it): BrowserWindow's setProgressBar, on every window there is, the jobs' fraction, or busy when
//   one can't say how far it's got; gone when none runs.
//   The Dock's badge (a Mac): the jobs' percent while they run, unless something needs you (main.js's
//   count goes first: badge()), so it shows with the window closed too.
//   As a job that ran 10 seconds or more ends (one you stopped aside): a notification with what it
//   made or why it couldn't, unless a Bridge AI window is in front; clicking it opens what it made
//   in the window that started it, its form as it was (or Tools, where that window doesn't have it).
//   One started from Finder (a Quick Action, door finder: server/quickactions.js) says so however
//   quick it was, a window in front or not (Finder is where you were), and one that ended as the app
//   was opening for it too; clicking it shows what it made in Finder.
//
// create({ app, BrowserWindow, Notification, platform, open, reveal, repaint, focused }): Electron's
// (a test's stand-ins); open(job): the job's form in the main window, shown, or Tools; reveal(path): a file shown in
// Finder; repaint(): main.js sets the Dock's badge again (badge() is part of it); focused(): a
// Bridge AI window is in front.
// Returns { update(state), badge(), state(), stop() }.
//
// Also a tool's form as each window left it, kept at once as the app quits or a window closes
// (keepForms), not a moment after its last change, when the page would keep it itself.
const LONG_MS = 10_000
const KEEP_MS = 800
// A Quick Action's job that ended this long before the app heard of it (opened for it): still news.
const FINDER_MS = 120_000

// The jobs running, as one fraction: each job's own (or its files done of all), or null when one
// can't say.
function fractionOf(list) {
  if (!list.length) return null
  let sum = 0
  for (const j of list) {
    const f = j.fraction != null ? j.fraction : j.total > 1 ? j.done / j.total : null
    if (f == null) return null
    sum += f
  }
  return Math.max(0, Math.min(1, sum / list.length))
}
// What a job made or why not, in one line, for its notification.
function sayEnd(j) {
  const outs = j.outputs || []
  if (j.state === 'done') {
    const body = outs.length === 1 ? `${outs[0].name}, in ${outs[0].where}` : outs.length ? `${outs.length} new files, in ${outs[0].where}` : String(j.text || j.notes?.[0] || 'Done').split('\n')[0]
    return { title: `${j.name} finished`, body: body.slice(0, 200) }
  }
  return { title: `${j.name} couldn't finish`, body: `${j.error?.why || 'It stopped.'}${j.error?.fix ? ` ${j.error.fix}` : ''}`.slice(0, 240) }
}

function create(o = {}) {
  const { app, BrowserWindow, Notification } = o
  const MAC = (o.platform || process.platform) === 'darwin'
  let running = []
  let pct = null
  let seen = null // ids of the jobs that ended, as first heard (none are news then)
  const shown = new Map() // id -> Notification (kept so macOS doesn't drop the click)
  const windows = () => { try { return (BrowserWindow?.getAllWindows?.() || []).filter((w) => !w.isDestroyed?.()) } catch { return [] } }

  function paint() {
    const f = fractionOf(running)
    // -1: none; 2 (above 1): busy, the bar that can't say how far.
    const v = !running.length ? -1 : f == null ? 2 : f
    for (const w of windows()) { try { w.setProgressBar(v) } catch { /* closing */ } }
    const was = pct
    pct = running.length ? (f == null ? '…' : `${Math.round(f * 100)}%`) : null
    if (pct !== was) o.repaint?.()
  }

  function tell(j) {
    if (!Notification || j.state === 'stopped') return
    const ms = Date.parse(j.ended || 0) - Date.parse(j.at || 0)
    const finder = j.door === 'finder'
    if (!finder && (!(ms >= LONG_MS) || o.focused?.())) return
    const { title, body } = sayEnd(j)
    let n
    try { n = new Notification({ title, body, silent: j.state === 'done' }) } catch { return }
    const made = finder && j.state === 'done' ? j.outputs?.[0]?.full : null
    n.on?.('click', () => { shown.delete(j.id); if (made && o.reveal) o.reveal(made); else o.open?.(j) })
    n.on?.('close', () => shown.delete(j.id))
    shown.set(j.id, n)
    try { n.show() } catch { /* no notifications here */ }
  }

  return {
    // What the server says now: { running, ended, awake } (server/tools/index.js active()).
    update(st) {
      if (!st || typeof st !== 'object') return
      running = Array.isArray(st.running) ? st.running : []
      const ended = Array.isArray(st.ended) ? st.ended : []
      // (The first word, as the app starts or the server comes back: what had ended is old news, but
      // for a Quick Action's that ended just now, as the app was opening for it.)
      if (seen === null) seen = new Set(ended.filter((j) => !(j.door === 'finder' && Date.now() - Date.parse(j.ended || 0) < FINDER_MS)).map((j) => j.id))
      for (const j of ended) if (!seen.has(j.id)) { seen.add(j.id); tell(j) }
      paint()
    },
    // The badge's text while jobs run (a Mac); '' otherwise.
    badge: () => (MAC && pct ? pct : ''),
    state: () => ({ running: running.length, fraction: fractionOf(running), badge: MAC && pct ? pct : '' }),
    stop() { running = []; paint(); for (const n of shown.values()) { try { n.close() } catch { /* gone */ } } shown.clear() },
  }
}

// Each window's page asked to keep what its tools' forms were left with now (it does a moment after
// each change: src/components/tools/toolsapi.js, window.bridgeKeepWork), and waited for until it
// has, or ms at the most: a page that hangs, has gone, or isn't one of Bridge AI's holds nothing up.
async function keepForms(windows = [], { ms = KEEP_MS } = {}) {
  const asks = windows.filter((w) => w && !w.isDestroyed?.()).map((w) => Promise.resolve()
    .then(() => w.webContents.executeJavaScript("typeof window.bridgeKeepWork === 'function' ? window.bridgeKeepWork() : false"))
    .then((done) => done === true, () => false))
  let timer
  const late = new Promise((r) => { timer = setTimeout(() => r(null), ms) })
  try { return await Promise.race([Promise.all(asks), late]) } finally { clearTimeout(timer) }
}

module.exports = { create, fractionOf, sayEnd, keepForms, LONG_MS, FINDER_MS }
