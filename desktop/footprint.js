// What the desktop app's own processes use, and whether the computer is on battery, told to the
// server (server/footprint.js, server/power.js) for Settings › About & Updates › What Bridge AI Uses:
//   Electron's app.getAppMetrics(): each process's memory (its working set) and processor time, by
//   what it is: the app itself, each window you can see (which one, by its title, and whether it
//   can be closed from there: an agent's or another computer's, never the main window), the
//   graphics process, the app's services, and the pages it keeps ready in the background (the
//   dictation pill's, Remote Screen's);
//   Electron's powerMonitor: on battery or plugged in (isOnBatteryPower; and as it changes, on-battery
//   and on-ac on a Mac, on-ac on Windows: elsewhere at the next word, within 5 minutes), so the server
//   does less in the background on battery and says so.
// Told as the app starts, every 5 minutes, as the power changes, and when the server asks (the page
// is looking: ask), at most every 2 seconds. Nothing else ticks here.
//
// create({ app, powerMonitor, BrowserWindow, webContents, fetch, URL_BASE, kindOf, helpers, every }):
// Electron's (a test's stand-ins); kindOf(win): what one of the app's windows is ('main', 'agent',
// 'computer', 'card', or null for the rest); helpers(): the pids of the app's own helper programs,
// measured by the server. Returns { tell, ask, close, stop }.
function create({ app, powerMonitor, BrowserWindow, webContents, fetch, URL_BASE, kindOf = () => null, helpers = () => [], every = 5 * 60_000 } = {}) {
  if (!app || typeof app.getAppMetrics !== 'function') return { tell: async () => null, ask() {}, close: () => false, stop() {} }
  const before = new Map() // pid -> its processor seconds at the last word (cumulativeCPUUsage)
  let lastAt = Date.now()
  let first = true
  const battery = () => {
    try {
      if (typeof powerMonitor?.isOnBatteryPower === 'function') return !!powerMonitor.isOnBatteryPower()
      return typeof powerMonitor?.onBatteryPower === 'boolean' ? powerMonitor.onBatteryPower : null
    } catch { return null }
  }
  // The pages each process draws, by its pid.
  const pagesBy = () => {
    const out = new Map()
    for (const wc of webContents?.getAllWebContents?.() || []) {
      try { const pid = wc.getOSProcessId(); out.set(pid, [...(out.get(pid) || []), wc]) } catch { /* gone */ }
    }
    return out
  }
  const winOf = (wc) => { try { return BrowserWindow?.fromWebContents?.(wc) || null } catch { return null } }
  function processes() {
    const now = Date.now()
    const gap = (now - lastAt) / 1000
    lastAt = now
    let metrics = []
    try { metrics = app.getAppMetrics() || [] } catch { return [] }
    const pages = pagesBy()
    const seen = new Set()
    const out = []
    for (const m of metrics) {
      seen.add(m.pid)
      const cum = Number(m.cpu?.cumulativeCPUUsage)
      let cpuS
      if (Number.isFinite(cum)) {
        const was = before.get(m.pid)
        cpuS = was == null ? (first ? 0 : cum) : Math.max(0, cum - was)
        before.set(m.pid, cum)
      } else cpuS = ((Number(m.cpu?.percentCPUUsage) || 0) / 100) * gap
      const p = { kind: 'utility', id: null, what: null, title: null, closable: false, mb: Math.round(((Number(m.memory?.workingSetSize) || 0) / 1024) * 10) / 10, pct: Number(m.cpu?.percentCPUUsage) || 0, cpuS: Math.round(cpuS * 100) / 100 }
      if (m.type === 'Browser') p.kind = 'app'
      else if (m.type === 'GPU') p.kind = 'gpu'
      else if (m.type === 'Tab') {
        const wcs = pages.get(m.pid) || []
        const win = wcs.map(winOf).find(Boolean)
        const k = win ? kindOf(win) : null
        let shown = false
        try { shown = !!win && !win.isDestroyed() && win.isVisible() } catch { /* gone */ }
        if (k && k !== 'main' && k !== 'agent' && k !== 'computer' && k !== 'card') p.what = k
        if (shown && ['main', 'agent', 'computer', 'card'].includes(k)) {
          p.kind = k === 'card' ? 'card' : 'window'
          p.id = win.id
          p.what = k
          try { p.title = String(win.getTitle() || '').slice(0, 80) } catch { /* gone */ }
          p.closable = k === 'agent' || k === 'computer'
        } else {
          p.kind = 'background'
          if (!p.what) p.what = wcs.some((wc) => { try { return /[?&]dictate=1/.test(wc.getURL()) } catch { return false } }) ? 'dictation' : null
        }
      }
      out.push(p)
    }
    for (const pid of [...before.keys()]) if (!seen.has(pid)) before.delete(pid)
    first = false
    return out
  }
  let last = 0
  let pending = null
  const tell = async () => {
    last = Date.now()
    const body = { battery: { on: battery() }, processes: processes(), helpers: [].concat(helpers() || []).filter((pid) => Number.isInteger(pid) && pid > 0).map((pid) => ({ pid })) }
    if (body.battery.on == null) delete body.battery
    try { await fetch(`${URL_BASE}/api/system/footprint`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) }) } catch { /* said again in a while */ }
    return body
  }
  // The server asked (the page is looking): now, or in a moment after the last word.
  const ask = () => {
    if (pending) return
    const wait = Math.max(0, 2000 - (Date.now() - last))
    pending = setTimeout(() => { pending = null; tell() }, wait)
  }
  // Close that window (an agent's or another computer's: never the main window, nor anything else).
  const close = (id) => {
    let w = null
    try { w = BrowserWindow?.fromId?.(Number(id)) || null } catch { /* none */ }
    if (!w || w.isDestroyed?.() || !['agent', 'computer'].includes(kindOf(w))) return false
    try { w.close() } catch { return false }
    setTimeout(tell, 1500)
    return true
  }
  const onPower = () => { tell() }
  powerMonitor?.on?.('on-battery', onPower)
  powerMonitor?.on?.('on-ac', onPower)
  const timer = setInterval(tell, every)
  timer.unref?.()
  tell()
  return {
    tell, ask, close,
    stop() { clearInterval(timer); clearTimeout(pending); powerMonitor?.removeListener?.('on-battery', onPower); powerMonitor?.removeListener?.('on-ac', onPower) },
  }
}

module.exports = { create }
