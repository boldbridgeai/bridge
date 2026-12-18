// A stand-in for macOS's privacy switches (TCC) for Screen Recording, Accessibility (with posting
// keys) and Input Monitoring, for the tests of desktop/owngrants.js and desktop/screenhelper.js: what
// System Settings lists, what each switch is, what a process of Bridge AI's or of the helper inside it
// is let do, and what `tccutil reset` does. Nothing here touches the real ones.
//   mode 'follows'  only Bridge AI is listed (the owner's Mac, 17 Dec): the helper inside Bridge AI
//                   has no entry of its own, and what it may do follows Bridge AI's switch (its
//                   running process as the switch was when it started, a new process as it is now)
//   mode 'own'      an older install that also lists the helper (Bridge AI Screen, added by an
//                   earlier version or by hand): two entries, each its own switch
// create({ mode, app: [kinds on for Bridge AI], helper: [kinds on for the helper] }), then:
//   turn(who, kind, on)     the person flips a switch in System Settings ('app' or 'helper')
//   tccutil(args)           `tccutil reset <service> <bundle id>`: that entry's switch off (recorded)
//   startApp(), startHelper()  a process starting: what it reads of itself stays as it was then
//   app()                   what Bridge AI's own process reads as it started (Electron's own view)
//   fresh()                 what a new process run as Bridge AI's reads now (own-access, the tools)
//   helperRunning()         what the running helper says (as it was when it started)
//   helperProbe()           what a new process of the helper reads now
//   listed(kind)            the names System Settings lists under that pane
//   resets                  each `tccutil` asked, in order
const ID = 'dev.bridge-ai.app'
const KINDS = ['screen', 'accessibility', 'post', 'listen']
const SERVICE = { ScreenCapture: ['screen'], Accessibility: ['accessibility'], PostEvent: ['post'], ListenEvent: ['listen'] }
const four = (set) => Object.fromEntries(KINDS.map((k) => [k, set.has(k)]))

function create({ mode = 'follows', app = [], helper = [] } = {}) {
  const sw = { app: new Set(app), helper: new Set(mode === 'own' ? helper : []) }
  // (Accessibility turned on lets a program post keys too, as macOS's does.)
  const withPost = (s) => { const x = new Set(s); if (x.has('accessibility')) x.add('post'); return x }
  const now = (who) => withPost(who === 'helper' && mode === 'follows' ? sw.app : sw[who])
  let appAt = four(now('app'))
  let helperAt = four(now('helper'))
  const resets = []
  return {
    mode,
    resets,
    turn(who, kind, on) { if (who === 'helper' && mode === 'follows') throw new Error('only Bridge AI is listed here'); if (on) sw[who].add(kind); else sw[who].delete(kind) },
    tccutil(args) {
      resets.push(args.join(' '))
      const [verb, service, id] = args
      if (verb !== 'reset') return false
      const who = id === ID ? 'app' : id === `${ID}.screen` && mode === 'own' ? 'helper' : null
      for (const k of SERVICE[service] || []) if (who) sw[who].delete(k)
      return true
    },
    startApp() { appAt = four(now('app')) },
    startHelper() { helperAt = four(now('helper')) },
    app: () => ({ ...appAt }),
    fresh: () => four(now('app')),
    helperRunning: () => ({ ...helperAt }),
    helperProbe: () => four(now('helper')),
    listed: (kind) => ['Bridge AI', ...(mode === 'own' && kind !== 'post' ? ['Bridge AI Screen'] : [])],
    switches: () => ({ app: [...sw.app].sort(), helper: [...sw.helper].sort() }),
  }
}

module.exports = { create, ID }
