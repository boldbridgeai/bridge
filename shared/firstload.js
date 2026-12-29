// The app's own first files: one that didn't come (the link to the computer dropped just then, or
// its server was starting) left an empty page for good, with nothing said. Now the page loads
// again by itself, 1 s later and then twice as long each time, 15 s at most, and says so. When
// nothing is drawn after 20 s for any other reason, it says that, with Reload. (Parts loaded later
// ask again on their own: src/lazyRetry.js.) In the page itself (vite.config.js puts it
// there), as no file of the app may be in yet; the page's script policy lets in this very script and no
// other inline one, by its hash (server/builtpage.js).
export const FIRST_LOAD = `(function () {
  var KEY = 'cc-first-load', note, again, q = location.search
  // (The desktop app's small windows over other apps, and the ones never shown, say nothing.)
  var quiet = /[?&](float|dictate|anywhere|card|shot|remote)=/.test(q)
  function drawn() { var r = document.getElementById('root'); return !!(r && r.childElementCount) }
  function tries(n) { try { if (n === undefined) { var v = JSON.parse(sessionStorage.getItem(KEY)); return v && Date.now() - v.at < 60000 ? v.n : 0 } sessionStorage.setItem(KEY, JSON.stringify({ n: n, at: Date.now() })) } catch (e) { return 0 } }
  function say(text) {
    if (quiet || drawn() || !document.body) return
    if (!note) {
      var dark = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches
      note = document.createElement('div')
      note.id = 'first-load'
      note.setAttribute('role', 'status')
      note.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;text-align:center;font:15px/1.45 -apple-system,system-ui,sans-serif;' + (dark ? 'background:#101216;color:#c9ced8' : 'background:#eef0f3;color:#3a4150')
      var p = document.createElement('p'), b = document.createElement('button')
      p.style.cssText = 'margin:0;max-width:340px'
      b.textContent = 'Reload'
      b.style.cssText = 'min-height:44px;padding:0 22px;border:0;border-radius:10px;background:#2563eb;color:#fff;font:600 15px -apple-system,system-ui,sans-serif'
      b.onclick = function () { location.reload() }
      note.append(p, b)
      document.body.append(note)
      new MutationObserver(function (_, o) { if (drawn()) { o.disconnect(); note.remove() } }).observe(document.getElementById('root'), { childList: true })
    }
    note.firstChild.textContent = text
  }
  function failed(e) {
    var t = e.target
    // (Its styles, though it's drawn: without them it's a heap of words. The page's own, before it has
    // loaded, not a later part's; 4 times at most, as by then you may be using it.)
    var styles = !!t && t.tagName === 'LINK' && t.rel === 'stylesheet' && document.readyState !== 'complete'
    if (again || !t || !(styles || (t.tagName === 'SCRIPT' && t.type === 'module' && !drawn()))) return
    var n = tries()
    if (styles && n >= 4) return
    tries(n + 1)
    again = setTimeout(function () { if (drawn() && !styles) { again = 0; return } location.reload() }, Math.min(1000 * Math.pow(2, n), 15000))
    // (Said from the second time on: a first one is over before it could be read.)
    if (n) say("Bridge AI couldn't load from your computer yet. Trying again\\u2026")
  }
  addEventListener('error', failed, true)
  setTimeout(function () { if (!again) say("Bridge AI is taking a while to load from your computer.") }, 20000)
})()`
