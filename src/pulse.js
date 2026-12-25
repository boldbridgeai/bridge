// A live stream (api.js) can go quiet with neither end told: the computer slept, a phone changed
// networks, or a router let the connection go. The browser goes on holding it open, so nothing
// comes and nothing fails, and what it kept up to date (agents, Chat, what's queued) stays as it
// was until a reload. So the server says it's there every so often (event: beat, with how often, in
// ms), and a stream that has said so, then nothing at all for over twice that, is taken as gone. A
// server from before never says it, and its streams are left alone.
export function watchPulse(es, gone) {
  let every = 0
  let heard = Date.now()
  let timer = null
  const look = () => {
    if (!every || Date.now() - heard <= every * 2.4) return
    stop()
    gone()
  }
  // (Back from being hidden, or from sleep, when timers were held: looked at once.)
  const shown = () => { if (!document.hidden) look() }
  const stop = () => { clearInterval(timer); document.removeEventListener('visibilitychange', shown); window.removeEventListener('online', shown) }
  es.addEventListener('beat', (e) => {
    heard = Date.now()
    let ms = 0
    try { ms = Number(JSON.parse(e.data).ms) } catch { /* partial frame */ }
    if (every || !(ms > 0)) return
    every = ms
    timer = setInterval(look, Math.max(250, ms / 5))
  })
  document.addEventListener('visibilitychange', shown)
  window.addEventListener('online', shown)
  return stop
}
