// A meeting recording, and the computer's sleep (server/meetings.js power). While one records, the
// app keeps the computer from going to sleep by itself (Electron's powerSaveBlocker,
// 'prevent-app-suspension': the screen may still dim, turn off and lock), so a meeting nobody
// touches the computer in isn't cut off, and tells the server so the meeting can say it. When it
// sleeps anyway (the lid closed, Sleep from the menu), the server is told as it goes and as it wakes,
// each with when it happened (a word sent as it went to sleep may only get there once it's awake):
// the recording pauses and carries on. Everything is the same on macOS, Windows and Linux, where
// Electron says the same.
//
// create({ powerMonitor, powerSaveBlocker, fetch, URL_BASE, every }): Electron's (a test's stand-ins),
// and the fetch that reaches this computer's server. recording(on): whether a meeting records now
// (main.js, from /api/calls as it watches the calls). Returns { recording, state, stop }.
function create({ powerMonitor, powerSaveBlocker, fetch, URL_BASE, every = 60_000 } = {}) {
  if (!powerMonitor || !powerSaveBlocker) return { recording() {}, state: () => null, stop() {} }
  let blocker = null
  let on = false
  const tell = (body) => fetch(`${URL_BASE}/api/meetings/power`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
    .then((r) => (r.ok ? r.json() : null), () => null)
  const holding = () => blocker != null && (() => { try { return powerSaveBlocker.isStarted(blocker) } catch { return false } })()
  const hold = () => { if (!holding()) { try { blocker = powerSaveBlocker.start('prevent-app-suspension') } catch { blocker = null } } }
  const letGo = () => { if (blocker != null) { try { powerSaveBlocker.stop(blocker) } catch { /* stopped */ } } blocker = null }
  function recording(now) {
    now = !!now
    if (now === on) return
    on = now
    if (on) hold(); else letGo()
    tell({ awake: on && holding() })
  }
  const onSuspend = () => { tell({ state: 'sleep', at: Date.now() }) }
  const onResume = () => { tell({ state: 'wake', at: Date.now() }) }
  powerMonitor.on('suspend', onSuspend)
  powerMonitor.on('resume', onResume)
  // Said again while it records (the server forgets a word after three minutes, so an app that's
  // gone doesn't leave it saying the computer is kept awake).
  const timer = setInterval(() => { if (on) { hold(); tell({ awake: holding() }) } }, every)
  timer.unref?.()
  return {
    recording,
    state: () => ({ recording: on, awake: holding() }),
    stop() { clearInterval(timer); letGo(); powerMonitor.removeListener?.('suspend', onSuspend); powerMonitor.removeListener?.('resume', onResume) },
  }
}

module.exports = { create }
