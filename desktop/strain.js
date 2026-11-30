// How hard the computer is pushed, from the system, for the server (server/strain.js): while it's
// hot or slowed down, a meeting recording does less of Bridge AI's own work and says so.
// macOS says its thermal state (nominal, fair, serious, critical) as it changes; macOS and Windows
// say when they limit the CPU's speed (a percent: below 100 is slowed). With them goes how much of
// one core the app's own processes (its windows, the GPU's) use, so the meeting can say when the
// heat is mostly from something else. Told when either changes, and every minute while the app
// runs (the server forgets a word after three, so an app that's gone doesn't leave it thinking the
// computer is hot). Linux says neither: nothing is told.
//
// create({ powerMonitor, app, fetch, URL_BASE, platform, every }): Electron's powerMonitor and app
// (a test's stand-ins), the fetch that reaches this computer's server. Returns { tell, state, stop }.
function create({ powerMonitor, app, fetch, URL_BASE, platform = process.platform, every = 60_000 } = {}) {
  const MAC = platform === 'darwin'
  if (!powerMonitor || !(MAC || platform === 'win32')) return { tell: async () => null, state: () => null, stop() {} }
  const thermalNow = () => { try { return MAC && typeof powerMonitor.getCurrentThermalState === 'function' ? powerMonitor.getCurrentThermalState() : null } catch { return null } }
  const st = { thermal: thermalNow(), speedLimit: null }
  // The app's own processes, as a share of one core since the last look (Electron's own figures).
  const appCpu = () => {
    try { return Math.round((app?.getAppMetrics?.() || []).reduce((n, p) => n + (Number(p.cpu?.percentCPUUsage) || 0), 0)) } catch { return null }
  }
  let last = ''
  const tell = async () => {
    const body = { ...st, appCpu: appCpu() }
    last = JSON.stringify(st)
    try { await fetch(`${URL_BASE}/api/system/strain`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) }) } catch { /* said again in a minute */ }
    return body
  }
  // Electron hands these over as { state } and { limit } (older versions, the value itself).
  const of = (a, b, k) => (a && typeof a === 'object' && k in a ? a[k] : b !== undefined ? b : a)
  const changed = () => { if (JSON.stringify(st) !== last) tell() }
  const onThermal = (a, b) => { const v = of(a, b, 'state'); st.thermal = typeof v === 'string' ? v : thermalNow(); changed() }
  const onLimit = (a, b) => { const v = Number(of(a, b, 'limit')); st.speedLimit = Number.isFinite(v) ? v : null; changed() }
  if (MAC) powerMonitor.on?.('thermal-state-change', onThermal)
  powerMonitor.on?.('speed-limit-change', onLimit)
  const timer = setInterval(tell, every)
  timer.unref?.()
  tell()
  return {
    tell,
    state: () => ({ ...st }),
    stop() { clearInterval(timer); powerMonitor.removeListener?.('thermal-state-change', onThermal); powerMonitor.removeListener?.('speed-limit-change', onLimit) },
  }
}

module.exports = { create }
