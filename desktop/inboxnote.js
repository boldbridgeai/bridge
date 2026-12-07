// Files from one of your devices landed in Bridge AI Inbox (server/transfers.js says so on the app's
// own feed, event: inbox, once for each batch): a quiet notification naming the file, or how many,
// and the device, as Pass It's is. A click shows it in Finder (Explorer, the file manager), where it
// landed: the server's own Show in Finder for that copy (POST /api/transfers/:id/reveal), so the
// app opens nothing it's handed but an id.
//
// create({ Notification, reveal }): Electron's (a test's stand-in); reveal(id): ask the server to
// show that copy. Returns { say(x), stop() }.
const ID = /^[\w-]{1,40}$/

function create({ Notification, reveal } = {}) {
  const shown = new Map() // id -> Notification (kept so macOS doesn't drop the click handler)
  return {
    // x: { id, title, body, reveal, count } as the server sends it.
    say(x) {
      if (!Notification || (Notification.isSupported && !Notification.isSupported()) || typeof x?.title !== 'string' || !ID.test(String(x.id))) return null
      let n
      try { n = new Notification({ title: x.title.slice(0, 120), body: String(x.body || '').slice(0, 200), silent: true }) } catch { return null }
      const at = ID.test(String(x.reveal)) ? x.reveal : x.id
      n.on?.('click', () => { shown.delete(x.id); Promise.resolve().then(() => reveal?.(at)).catch(() => {}) })
      n.on?.('close', () => shown.delete(x.id))
      shown.set(x.id, n)
      if (shown.size > 20) shown.delete(shown.keys().next().value)
      try { n.show() } catch { /* no notifications here */ }
      return n
    },
    stop() { for (const n of shown.values()) { try { n.close() } catch { /* gone */ } } shown.clear() },
  }
}

module.exports = { create }
